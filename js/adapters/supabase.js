import { ConflictError } from './common.js';
import { explain } from '../auth.js';

/* Đọc ghi cơ sở dữ liệu Supabase. Mỗi lần đồng bộ chỉ hỏi các bản ghi có version lớn hơn bản mới nhất đã có,
   nên khi không ai sửa gì thì gần như không tốn dung lượng tải của gói miễn phí. */
export class SupabaseAdapter {
  kind = 'supabase'; label = 'Team database';
  #rows = new Map(); #seen = 0; #pull = null;
  constructor(client) { this.client = client; }
  #keep(r) { const k = `${r.coll}/${r.id}`; if (!(this.#rows.get(k)?.version > r.version)) this.#rows.set(k, r); }
  async #load() {
    for (;;) {
      const { data, error, status } = await this.client.from('records').select('coll,id,data,version,deleted').gt('version', this.#seen).order('version').limit(1000);
      if (error) throw new Error(explain({ ...error, status }));
      if (!data.length) return;
      for (const r of data) this.#keep(r);
      this.#seen = data.at(-1).version;
    }
  }
  // Store gọi list cho cả 4 nhóm cùng lúc: dùng chung một lần tải.
  async list(coll) {
    await (this.#pull ??= this.#load().finally(() => { this.#pull = null; }));
    const records = [...this.#rows.values()].filter((r) => r.coll === coll && !r.deleted).map((r) => ({ id: r.id, data: structuredClone(r.data), tag: r.version }));
    return { records, problems: [] };
  }
  async #call(fn, coll, id, tag, more = {}) {
    const { data, error, status } = await this.client.rpc(fn, { p_coll: coll, p_id: id, p_version: tag ?? null, p_force: tag === null, ...more });
    if (error?.code === 'PT409') throw new ConflictError();
    if (error) throw new Error(explain({ ...error, status }));
    return data;
  }
  async put(coll, id, data, tag) {
    const version = await this.#call('save_record', coll, id, tag, { p_data: data });
    this.#keep({ coll, id, data: structuredClone(data), version, deleted: false });
    return version;
  }
  async decide(id, kind, ok, at) {
    const { error, status } = await this.client.rpc('decide_request', { p_id: id, p_kind: kind, p_ok: ok, p_at: at });
    if (error) throw new Error(explain({ ...error, status }));
  }
  async remove(coll, id, tag) {
    const version = await this.#call('remove_record', coll, id, tag);
    if (version) this.#keep({ coll, id, data: {}, version, deleted: true }); else this.#rows.delete(`${coll}/${id}`);
  }
}
