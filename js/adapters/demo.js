import { checkTag } from './common.js';
import { sampleData } from '../sample.js';

const KEY = 'pm-demo-v2';
// Dữ liệu mẫu, chỉ nằm trong trình duyệt này.
export class DemoAdapter {
  kind = 'demo';
  label = 'Sample data';
  constructor() {
    try { this.db = JSON.parse(localStorage.getItem(KEY)); } catch { /* trình duyệt chặn lưu */ }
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
  async remove(coll, id, tag) { const cur = this.db[coll]?.[id]; if (!cur) return; checkTag(tag, cur.tag); delete this.db[coll][id]; this.#persist(); }
}
