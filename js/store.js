// Bộ nhớ chung của app: đọc từ nơi lưu, giữ bản sao trong bộ nhớ, báo khi có thay đổi.
export const COLLECTIONS = ['settings', 'members', 'tasks', 'updates'];

export class Store extends EventTarget {
  adapter = null; me = ''; problems = []; lastSync = null;
  #data = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()]));
  #writes = 0; #busy = null;
  async use(adapter) {
    // Chỉ đổi nơi lưu khi đã đọc được, tránh trộn dữ liệu của hai nơi.
    if (this.#busy) await this.#busy.catch(() => {});
    const loaded = await this.#read(adapter);
    this.adapter = adapter; this.#apply(loaded);
    this.dispatchEvent(new Event('change'));
  }
  async #read(adapter) { return Promise.all(COLLECTIONS.map((c) => adapter.list(c))); }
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
  async save(coll, obj, tag = this.tag(coll, obj.id)) {
    const data = { ...obj, updatedAt: new Date().toISOString(), updatedBy: this.me || '' };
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
  // Trả lời yêu cầu chờ duyệt: máy chủ tự sửa công việc, app chỉ tải lại phần vừa đổi.
  async decide(id, kind, ok, at) {
    this.#writes++;
    try { await this.adapter.decide(id, kind, ok, at); } finally { this.#writes++; }
    await this.#busy?.catch(() => {});
    await this.refresh();
  }
  get project() { return { id: 'project', name: 'New project', ...this.get('settings', 'project') }; }
  export() { return Object.fromEntries(COLLECTIONS.map((c) => [c, this.all(c)])); }
}
export const store = new Store();
