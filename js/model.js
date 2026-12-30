// Quy tắc nghiệp vụ, tách khỏi giao diện để dễ kiểm tra.
import { today, num, isDate } from './util.js';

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
