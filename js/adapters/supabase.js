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
  // Store gọi list cho mọi nhóm cùng lúc: dùng chung một lần tải.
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
  // Các hàm tự kiểm tra quyền rồi tự sửa bản ghi ở máy chủ. Store tải lại phần vừa đổi sau khi gọi.
  async #run(fn, args) { const { error, status } = await this.client.rpc(fn, args); if (error) throw new Error(explain({ ...error, status })); }
  decide(id, kind, ok, at) { return this.#run('decide_request', { p_id: id, p_kind: kind, p_ok: ok, p_at: at }); }
  decideDocs(items, ok) { return this.#run('decide_library', { p_items: items, p_ok: ok }); }
  tick(id, sub, done) { return this.#run('tick_sub', { p_id: id, p_sub: sub, p_done: done }); }
  readNotices(ids) { return this.#run('read_notices', { p_ids: ids }); }
  repeat(id, { day, start, end }, today) { return this.#run('repeat_task', { p_id: id, p_day: day, p_start: start, p_end: end, p_today: today }); }
  mergeTags(from, to) { return this.#run('merge_tags', { p_from: from, p_to: to }); }
  dailyCheck(day) { return this.#run('daily_check', { p_today: day }); }
  async remove(coll, id, tag) {
    const version = await this.#call('remove_record', coll, id, tag);
    if (version) this.#keep({ coll, id, data: {}, version, deleted: true }); else this.#rows.delete(`${coll}/${id}`);
  }
}
