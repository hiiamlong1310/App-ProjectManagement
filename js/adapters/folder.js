import { checkTag } from './common.js';
import { safeId } from '../util.js';

/* Đọc ghi thư mục SharePoint đã đồng bộ về máy bằng OneDrive.
   Mỗi bản ghi là một file JSON nhỏ để nhiều người sửa cùng lúc ít đụng nhau. */
const tagOf = (f) => `${f.lastModified}-${f.size}`;
const missing = (e) => e?.name === 'NotFoundError';

export class FolderAdapter {
  kind = 'folder';
  #cache = new Map();
  constructor(root) { this.root = root; this.label = `Folder: ${root.name || 'selected folder'}`; }
  async #dir(coll, create = false) {
    try { return await this.root.getDirectoryHandle(coll, { create }); } catch (e) { if (missing(e) && !create) return null; throw e; }
  }
  async #file(dir, id) {
    try { return await (await dir.getFileHandle(`${id}.json`)).getFile(); } catch (e) { if (missing(e)) return null; throw e; }
  }
  async list(coll) {
    const dir = await this.#dir(coll), records = [], problems = [];
    if (!dir) return { records, problems };
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind !== 'file' || !name.endsWith('.json')) continue;
      const id = name.slice(0, -5), key = `${coll}/${id}`;
      let file;
      try { file = await handle.getFile(); } catch (e) { if (missing(e)) continue; throw e; }
      const tag = tagOf(file), hit = this.#cache.get(key);
      if (hit?.tag === tag) { records.push({ id, data: structuredClone(hit.data), tag }); continue; }
      try {
        const data = JSON.parse(await file.text());
        // Khi hai máy cùng sửa, OneDrive tạo bản sao tên khác, ví dụ "abc-PC01.json".
        if (!safeId(id) || data?.id !== id) { problems.push(`${coll}/${name}`); continue; }
        this.#cache.set(key, { data, tag });
        records.push({ id, data: structuredClone(data), tag });
      } catch {
        problems.push(`${coll}/${name}`);
        if (hit) records.push({ id, data: structuredClone(hit.data), tag }); // file đang đồng bộ dở
      }
    }
    return { records, problems };
  }
  async put(coll, id, data, tag) {
    const dir = await this.#dir(coll, true);
    const cur = await this.#file(dir, id);
    checkTag(tag, cur ? tagOf(cur) : undefined);
    const handle = await dir.getFileHandle(`${id}.json`, { create: true });
    const w = await handle.createWritable();
    try { await w.write(JSON.stringify(data, null, 1)); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; }
    const next = tagOf(await handle.getFile());
    this.#cache.set(`${coll}/${id}`, { data: structuredClone(data), tag: next });
    return next;
  }
  async remove(coll, id, tag) {
    const dir = await this.#dir(coll);
    const cur = dir && await this.#file(dir, id);
    if (!cur) return;
    checkTag(tag, tagOf(cur));
    await dir.removeEntry(`${id}.json`);
    this.#cache.delete(`${coll}/${id}`);
  }
}

export const folderSupported = () => {
  try { return typeof window.showDirectoryPicker === 'function' && window.self === window.top; } catch { return false; }
};
export const pickFolder = () => window.showDirectoryPicker({ id: 'pm-data', mode: 'readwrite' });

// Nhớ thư mục đã chọn để lần sau chỉ cần cấp lại quyền.
const idb = () => new Promise((ok, no) => {
  const r = indexedDB.open('pm-handles', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('h');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function tx(mode, fn) {
  const db = await idb();
  try { return await new Promise((ok, no) => { const t = db.transaction('h', mode), q = fn(t.objectStore('h')); t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); }); } finally { db.close(); }
}
export const rememberFolder = (h) => tx('readwrite', (s) => s.put(h, 'root'));
export const forgetFolder = () => tx('readwrite', (s) => s.delete('root'));
export const recallFolder = () => tx('readonly', (s) => s.get('root'));
