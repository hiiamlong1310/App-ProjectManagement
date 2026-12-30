import { checkTag } from './common.js';
import { sampleData } from '../sample.js';
import { answerAsk, answerDoc } from '../model.js';

const KEY = 'pm-demo-v4';
// Dữ liệu mẫu, chỉ nằm trong trình duyệt này.
export class DemoAdapter {
  kind = 'demo';
  label = 'Sample data';
  constructor() {
    try { localStorage.removeItem('pm-demo-v3'); this.db = JSON.parse(localStorage.getItem(KEY)); } catch { /* trình duyệt chặn lưu */ }
    if (!this.db) this.reset();
  }
  reset() { this.db = {}; for (const [c, rows] of Object.entries(sampleData())) { this.db[c] = {}; for (const r of rows) this.db[c][r.id] = { data: r, tag: 1 }; } this.#persist(); }
  #persist() { try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch { /* vẫn chạy trong bộ nhớ */ } }
  async list(coll) {
    const records = Object.entries(this.db[coll] ?? {}).map(([id, r]) => ({ id, data: structuredClone(r.data), tag: r.tag }));
    return { records, problems: [] };
  }
  async put(coll, id, data, tag) {
    const cur = (this.db[coll] ??= {})[id];
    checkTag(tag, cur?.tag);
    this.db[coll][id] = { data: structuredClone(data), tag: (cur?.tag ?? 0) + 1 };
    this.#persist();
    return this.db[coll][id].tag;
  }
  async remove(coll, id, tag) {
    const cur = this.db[coll]?.[id]; if (!cur) return; checkTag(tag, cur.tag);
    // Xóa một nhánh Library thì các nhánh bên dưới cũng mất, như ở máy chủ.
    if (coll === 'library') for (const [k, r] of Object.entries(this.db.library)) if (r.data.parent === id) await this.remove(coll, k, null);
    delete this.db[coll][id]; this.#persist();
  }
  // Những việc mà với Supabase là do máy chủ làm.
  async #answer(coll, id, next) { if (next) await this.put(coll, id, next, null); else await this.remove(coll, id, null); }
  async #forget(test) { for (const r of Object.values(this.db.notices ?? {})) if (test(r.data)) await this.remove('notices', r.data.id, null); }
  async decide(id, kind, ok) {
    await this.#answer('tasks', id, answerAsk(this.db.tasks[id].data, kind, ok, '', new Date().toISOString()));
    await this.#forget((n) => n.kind === 'ask' && n.ref === id && n.ask === kind);
  }
  async decideDocs(items, ok) {
    for (const { id } of items) await this.#answer('library', id, answerDoc(this.db.library[id].data, ok, '', new Date().toISOString()));
    const left = new Set(Object.values(this.db.library).map((r) => r.data.ask?.by)); await this.#forget((n) => n.kind === 'lib-ask' && !left.has(n.by));
  }
  async readNotices(ids) { for (const id of ids) { const r = this.db.notices?.[id]; if (r && !r.data.read) await this.put('notices', id, { ...r.data, read: new Date().toISOString() }, null); } }
}
