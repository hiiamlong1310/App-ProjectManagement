/* Mọi nơi lưu dữ liệu đều có cùng 3 hàm, nên đổi nơi lưu không phải sửa giao diện:
   list(coll)               -> { records: [{ id, data, tag }], problems: [tên file] }
   put(coll, id, data, tag) -> tag mới
   remove(coll, id, tag)
   tag: phiên bản đã đọc. undefined = bản ghi mới, null = chủ động ghi đè. */
export class ConflictError extends Error {
  constructor() { super('Someone else just edited this item.'); this.name = 'ConflictError'; }
}
export function checkTag(expected, current) {
  if (expected === null) return;
  if ((expected ?? undefined) !== (current ?? undefined)) throw new ConflictError();
}
