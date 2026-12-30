// Quy tắc nghiệp vụ, tách khỏi giao diện để dễ kiểm tra.
import { today, num, isDate, addDays, dm, parse, iso } from './util.js';

export const STATUSES = [['todo', 'To do'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
export const PRIORITIES = [['high', 'High'], ['normal', 'Normal'], ['low', 'Low']];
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

/* Yêu cầu chờ duyệt nằm ngay trong công việc, ở asks: { dates, remove, assign }. Luật thật ở supabase/schema.sql. */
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
// Các ngày bấm chọn sẵn, bỏ ngày trùng.
const days = (list) => list.filter(([, d], i) => list.findIndex(([, x]) => x === d) === i).map(([l, d]) => [d, l, dm(d)]);
const byDay = (a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
export const dueChoices = (from = today()) => { const d = parse(from); return days([['Today', from], ['Tomorrow', addDays(from, 1)], ['In 3 days', addDays(from, 3)], ['In 1 week', addDays(from, 7)], ['In 2 weeks', addDays(from, 14)], ['End of month', iso(new Date(d.getFullYear(), d.getMonth() + 1, 0))]].sort(byDay)); };
export const startChoices = (from = today()) => days([['Today', from], ['Tomorrow', addDays(from, 1)], ['Next Monday', addDays(from, 7 - ((parse(from).getDay() + 6) % 7))]]);
export const laterChoices = (day) => days([['Current', day], ['+1 day', addDays(day, 1)], ['+3 days', addDays(day, 3)], ['+1 week', addDays(day, 7)]]);
