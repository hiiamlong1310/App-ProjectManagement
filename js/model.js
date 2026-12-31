// Quy tắc nghiệp vụ, tách khỏi giao diện để dễ kiểm tra.
import { today, num, isDate, addDays, diffDays } from './util.js';

export const STATUSES = [['todo', 'To do'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
export const PRIORITIES = [['normal', 'Normal'], ['high', 'High']];
export const IMPORTANCE = [['low', 'Low'], ['high', 'High']];
// Việc cũ có ưu tiên Low, hoặc chưa có Important, thì hiện là mức thường.
export const levelOf = (list, key) => (key === 'high' ? 'high' : list[0][0]);
export const nameOf = (list, key) => list.find(([k]) => k === key)?.[1] ?? '';

export const isLate = (t, day = today()) => t.status !== 'done' && isDate(t.end) && t.end < day;
// Tiến độ đi cùng trạng thái để Kanban, Gantt và cập nhật hàng ngày không lệch nhau.
export function applyProgress(task, progress, blocked) {
  const p = Math.min(100, Math.max(0, Math.round(num(progress))));
  return { ...task, progress: p, status: p >= 100 ? 'done' : blocked ? 'blocked' : p > 0 || task.status !== 'todo' ? 'doing' : 'todo' };
}
export function applyStatus(task, status) {
  let progress = num(task.progress);
  if (status === 'done') progress = 100;
  else if (status === 'todo') progress = 0;
  else if (progress >= 100) progress = 90;
  return { ...task, status, progress };
}

/* Việc nhỏ (sub task): subs = [{ id, title, memberId, end, done, doneBy, doneAt }]. Có việc nhỏ thì % của công việc là tỉ lệ việc nhỏ đã xong. */
export const subsOf = (t) => (Array.isArray(t?.subs) ? t.subs : []);
export const subCount = (t) => { const l = subsOf(t); return [l.filter((s) => s.done).length, l.length]; };
export const newSub = (id, title, more) => ({ id, title, memberId: '', end: '', done: false, ...more });
export function fromSubs(t, blocked = t.status === 'blocked') {
  const [k, n] = subCount(t); if (!n) return t;
  const next = applyProgress(t, (100 * k) / n, blocked);
  return next.status !== 'blocked' && next.blocker ? { ...next, blocker: '' } : next;
}
const setDone = ({ doneBy, doneAt, ...s }, done, me, at) => (done ? { ...s, done, doneBy: me, doneAt: at } : { ...s, done });
export const tickSub = (t, id, done, me, at) => fromSubs({ ...t, subs: subsOf(t).map((s) => (s.id === id && s.done !== done ? setDone(s, done, me, at) : s)) });
// ids: mã của mọi việc nhỏ đã xong. Dùng khi đánh dấu nhiều việc cùng lúc trong hộp thoại.
export const markSubs = (t, ids, me, at, blocked) => fromSubs({ ...t, subs: subsOf(t).map((s) => (s.done === ids.includes(s.id) ? s : setDone(s, !s.done, me, at))) }, blocked);
// Trạng thái mới có trái với việc nhỏ không: Done mà còn việc chưa xong, rời Done mà mọi việc đã xong, về To do mà đã có việc xong.
export const clash = (t, status) => { const [k, n] = subCount(t); return n > 0 && (status === 'done' ? k < n : status === 'todo' ? k > 0 : k === n); };
// Danh sách việc nhỏ lấy từ form. to: người đang được xin giao mà chưa trả lời; chọn người khác thì form bỏ to đi.
// direct: Admin và Supervisor giao ngay. Member giao cho người khác thì thành yêu cầu (asks.sub_<id>), người cũ giữ nguyên cho tới khi được duyệt.
export function takeSubs(t, list, me, at, direct) {
  const asks = { ...t.asks }, was = new Map(subsOf(t).map((s) => [s.id, s]));
  const subs = list.map(({ to, ...x }) => {
    const k = `sub_${x.id}`, old = was.get(x.id), s = x.done === !!old?.done ? x : setDone(x, x.done, me, at), kept = old?.memberId ?? '';
    if (!to) delete asks[k];
    if (direct || !s.memberId || s.memberId === me || s.memberId === kept) return s;
    asks[k] = { by: me, at, to: s.memberId }; return { ...s, memberId: kept };
  });
  for (const k of Object.keys(asks)) if (k.startsWith('sub_') && !subs.some((s) => `sub_${s.id}` === k)) delete asks[k];
  return { subs, asks };
}

/* Yêu cầu chờ duyệt nằm ngay trong công việc, ở asks: { dates, remove, assign, sub_<id> }. Luật thật ở supabase/schema.sql. */
const moved = (t, v) => v.start !== t.start || v.end !== t.end;
// Member sửa việc của mình: tên, ưu tiên... lưu ngay; ngày và người phụ trách giữ nguyên và ghi thành yêu cầu.
export function askFor(t, { start, end, memberId, why, ...free }, me, at) {
  const asks = { ...t.asks };
  if (moved(t, { start, end })) asks.dates = { by: me, at, start, end, ...(why ? { why } : {}) };
  if (memberId !== t.memberId) asks.assign = { by: me, at, to: memberId };
  return { ...t, ...free, asks };
}
// Admin hoặc Supervisor sửa thẳng phần nào thì yêu cầu về phần đó coi như đã giải quyết.
export function settle(t, v) {
  if (!t.asks) return { ...t, ...v };
  const asks = { ...t.asks };
  if (moved(t, v)) delete asks.dates;
  if (v.memberId !== t.memberId) delete asks.assign;
  return { ...t, ...v, asks };
}
/* Bản rút gọn của decide_request và decide_library trong schema.sql, dùng cho dữ liệu mẫu vì không có máy chủ. Trả về null nếu bản ghi bị xóa. */
export function answerAsk(t, kind, ok, by, at) {
  const { [kind]: a, ...asks } = t.asks ?? {}; if (!a) return t;
  if (ok && kind === 'remove') return null;
  const next = { ...t, asks, answer: { kind, ok, by, to: a.by, at } }; if (!ok) return next;
  if (kind === 'dates') return { ...next, start: a.start, end: a.end };
  if (kind === 'assign') return { ...next, memberId: a.to };
  return { ...next, subs: subsOf(t).map((s) => (`sub_${s.id}` === kind ? { ...s, memberId: a.to } : s)) };
}
// Việc của lần kế tiếp. Bản này dùng cho dữ liệu mẫu và thư mục trên máy; với Supabase là hàm repeat_task trong schema.sql, sửa thì sửa cả hai.
//   Giữ tên, người, mức ưu tiên, thẻ, link, ghi chú và việc nhỏ. Bỏ tiến độ, lý do Blocked và yêu cầu chờ duyệt.
export const turnId = (t, day) => `${t.series}-${day.replaceAll('-', '')}`;
export function nextTask({ asks, answer, blocker, repeat, ...t }, { day, start, end }, isMember = () => true) {
  const gap = diffDays(t.start, start), keep = (id) => (id && isMember(id) ? id : '');
  return { ...t, id: turnId(t, day), start, end, memberId: keep(t.memberId), status: 'todo', progress: 0, repeat: { ...repeat, day },
    ...(t.subs ? { subs: subsOf(t).map(({ doneBy, doneAt, ...s }) => ({ ...s, done: false, memberId: keep(s.memberId), end: isDate(s.end) ? addDays(s.end, gap) : '' })) } : {}) };
}
// Gộp, đổi tên hoặc bỏ thẻ (to để trống) trên một công việc. Bản của máy chủ là merge_tags.
export function mergeTags(t, from, to) { const f = new Set(from); return { ...t, tags: [...new Set((t.tags ?? []).map((x) => (f.has(x) ? to : x)).filter(Boolean))] }; }
export function answerDoc({ ask, ...d }, ok, by, at) {
  if (ask?.kind === (ok ? 'remove' : 'add')) return null;
  return ok ? { ...d, ...ask?.set, updatedBy: ask?.by ?? by, updatedAt: at, approvedBy: by } : d;
}
