// Quy tắc nghiệp vụ, tách khỏi giao diện để dễ kiểm tra.
import { today, num, isDate } from './util.js';

export const STATUSES = [['todo', 'Chưa làm'], ['doing', 'Đang làm'], ['blocked', 'Đang vướng'], ['done', 'Hoàn thành']];
export const PRIORITIES = [['high', 'Cao'], ['normal', 'Bình thường'], ['low', 'Thấp']];
export const EQ_STATUSES = [['run', 'Đang chạy', '●'], ['setup', 'Cài đặt', '◆'], ['maint', 'Bảo trì', '▲'], ['stop', 'Dừng lỗi', '■'], ['off', 'Không dùng', '○']];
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
export const defectTotal = (r) => Object.values(r?.defects ?? {}).reduce((s, n) => s + num(n), 0);
export const hasActual = (r) => r?.actual !== null && r?.actual !== undefined && r?.actual !== '';
// Tỉ lệ lỗi = tổng số lỗi / tổng sản lượng đã làm (gồm cả hàng lỗi).
export function summarize(rows) {
  const done = rows.filter(hasActual);
  const plan = rows.reduce((s, r) => s + num(r.plan), 0), planDone = done.reduce((s, r) => s + num(r.plan), 0);
  const actual = done.reduce((s, r) => s + num(r.actual), 0), defects = done.reduce((s, r) => s + defectTotal(r), 0);
  return { plan, actual, defects, count: done.length, reach: planDone ? (actual / planDone) * 100 : null, rate: actual ? (defects / actual) * 100 : null };
}
// Trạng thái thiết bị trong ngày là lần cập nhật gần nhất tính tới ngày đó.
export function equipmentStatus(logs, equipmentId, day) {
  let best = null;
  for (const l of logs) if (l.equipmentId === equipmentId && l.date <= day && (!best || l.date > best.date)) best = l;
  return best ?? { status: 'off', note: '', date: null };
}
