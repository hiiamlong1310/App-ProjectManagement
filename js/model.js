// Quy tắc nghiệp vụ, tách khỏi giao diện để dễ kiểm tra.
import { today, num, isDate } from './util.js';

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
