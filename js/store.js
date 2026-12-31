// Bộ nhớ chung của app: đọc từ nơi lưu, giữ bản sao trong bộ nhớ, báo khi có thay đổi.
import { tickSub, nextTask, mergeTags } from './model.js';
// library: sơ đồ nhánh tài liệu. plans: lịch làm việc, mỗi người mỗi ngày một bản ghi (js/plan.js). notices: thông báo của riêng người đang đăng nhập, chỉ có ở nơi lưu có hàm readNotices.
export const COLLECTIONS = ['settings', 'members', 'tasks', 'updates', 'library', 'plans', 'notices'];

export class Store extends EventTarget {
  adapter = null; me = ''; problems = []; lastSync = null;
  #data = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()]));
  #writes = 0; #busy = null;
  // ready: chạy ngay khi có dữ liệu, trước lần vẽ đầu tiên. Dùng để ghi nhận ai đang dùng app.
  async use(adapter, ready) {
    // Chỉ đổi nơi lưu khi đã đọc được, tránh trộn dữ liệu của hai nơi.
    if (this.#busy) await this.#busy.catch(() => {});
    const loaded = await this.#read(adapter);
    this.adapter = adapter; this.#apply(loaded); ready?.();
    this.dispatchEvent(new Event('change'));
  }
  async #read(adapter) { return Promise.all(COLLECTIONS.map((c) => (c === 'notices' && !adapter.readNotices ? { records: [], problems: [] } : adapter.list(c)))); }
  #apply(results) {
    this.problems = results.flatMap((r) => r.problems);
    results.forEach((r, i) => { this.#data[COLLECTIONS[i]] = new Map(r.records.map((x) => [x.id, x])); });
    this.lastSync = new Date();
  }
  #print() { return JSON.stringify([COLLECTIONS.map((c) => [...this.#data[c].values()].map((r) => [r.id, r.tag]).sort((a, b) => (a[0] < b[0] ? -1 : 1))), this.problems]); }
  refresh() {
    if (!this.adapter) return Promise.resolve(false);
    return (this.#busy ??= this.#doRefresh().finally(() => { this.#busy = null; }));
  }
  async #doRefresh() {
    const adapter = this.adapter, before = this.#print(), writes = this.#writes;
    const loaded = await this.#read(adapter);
    if (adapter !== this.adapter || writes !== this.#writes) return false; // có lần lưu xen giữa, lần đọc này đã cũ
    this.#apply(loaded);
    const changed = this.#print() !== before;
    this.dispatchEvent(new Event(changed ? 'change' : 'sync'));
    return changed;
  }
  all(coll) { return [...this.#data[coll].values()].map((r) => r.data); }
  get(coll, id) { return this.#data[coll].get(id)?.data; }
  tag(coll, id) { return this.#data[coll].get(id)?.tag; }
  // tag: bản mà người dùng nhìn thấy lúc mở form. Bỏ trống thì dùng bản đang có.
  // quiet: sửa hàng loạt, giữ nguyên người sửa và giờ sửa cuối, vì tab Report dùng giờ đó để vẽ tiến độ.
  async save(coll, obj, tag = this.tag(coll, obj.id), quiet = false) {
    const data = quiet ? obj : { ...obj, updatedAt: new Date().toISOString(), updatedBy: this.me || '' };
    this.#writes++;
    const next = await this.adapter.put(coll, data.id, data, tag);
    this.#writes++;
    this.#data[coll].set(data.id, { id: data.id, data, tag: next });
    this.dispatchEvent(new Event('change'));
    return data;
  }
  async remove(coll, id, tag = this.tag(coll, id)) {
    this.#writes++;
    await this.adapter.remove(coll, id, tag);
    this.#writes++;
    this.#data[coll].delete(id);
    this.dispatchEvent(new Event('change'));
  }
  // Việc do máy chủ tự sửa bản ghi (duyệt, đánh dấu việc nhỏ, đã đọc thông báo): app chỉ tải lại phần vừa đổi.
  async #ask(run) {
    this.#writes++;
    try { await run(this.adapter); } finally { this.#writes++; }
    await this.#busy?.catch(() => {});
    await this.refresh();
  }
  decide(id, kind, ok, at) { return this.#ask((a) => a.decide(id, kind, ok, at)); }
  decideDocs(items, ok) { return this.#ask((a) => a.decideDocs(items, ok)); }
  readNotices(ids) { return this.#ask((a) => a.readNotices(ids)); }
  dailyCheck(day) { return this.#ask((a) => a.dailyCheck(day)); }
  tick(id, sub, done) { return this.adapter.tick ? this.#ask((a) => a.tick(id, sub, done)) : this.save('tasks', tickSub(this.get('tasks', id), sub, done, this.me, new Date().toISOString())); }
  // Tạo việc của lần kế tiếp cho các việc lặp lại đã tới ngày. list: [{ id, turn }]. Một việc lỗi thì các việc khác vẫn được tạo, lần sau thử lại.
  // Không có máy chủ thì tự ghi: việc mới trước, rồi mới gỡ luật lặp khỏi việc cũ, để mất mạng giữa chừng cũng không mất chuỗi.
  async repeat(list, today) {
    const each = async (run) => { for (const x of list) await run(x).catch(() => {}); };
    if (this.adapter.repeat) return this.#ask((a) => each(({ id, turn }) => a.repeat(id, turn, today)));
    await each(async ({ id, turn }) => {
      const t = this.get('tasks', id), next = nextTask(t, turn, (m) => !!this.get('members', m)), { repeat: _, ...old } = t;
      if (!this.get('tasks', next.id)) await this.save('tasks', { ...next, updatedAt: new Date().toISOString(), updatedBy: '' }, undefined, true);
      await this.save('tasks', old, undefined, true);
    });
  }
  // Gộp, đổi tên hoặc bỏ thẻ trên mọi công việc. from: mọi cách viết đang có của các thẻ được chọn.
  async mergeTags(from, to) {
    if (this.adapter.mergeTags) return this.#ask((a) => a.mergeTags(from, to));
    for (const t of this.all('tasks').filter((x) => x.tags?.some((n) => from.includes(n)))) await this.save('tasks', mergeTags(t, from, to), undefined, true);
  }
  get project() { return { id: 'project', name: 'New project', ...this.get('settings', 'project') }; }
  export() { return Object.fromEntries(COLLECTIONS.filter((c) => c !== 'notices').map((c) => [c, this.all(c)])); }
}
export const store = new Store();
