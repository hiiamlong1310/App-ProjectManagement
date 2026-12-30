// Tính số liệu cho tab Report. Không đụng tới giao diện để dễ kiểm tra.
import { addDays, diffDays, isDate, isWeekend, iso, num, clamp } from './util.js';
import { holidayOn } from './holidays.js';
import { subsOf } from './model.js';

const pct = (v) => clamp(num(v), 0, 100);
const real = (t) => isDate(t.start) && isDate(t.end) && t.start <= t.end;
export const isOpen = (t) => t.status !== 'done';
export const isOff = (d, off) => isWeekend(d) || !!holidayOn(d, off);
// n ngày làm việc tính từ ngày from (gồm cả from nếu là ngày làm việc). step -1: đi lùi về quá khứ, vẫn trả về theo thứ tự thời gian.
export function workDays(from, n, off, step = 1) {
  const out = []; for (let d = from, i = 0; out.length < n && i < 500; d = addDays(d, step), i++) if (!isOff(d, off)) out.push(d);
  return step < 0 ? out.reverse() : out;
}
const countWork = (a, b, off) => { let n = 0; for (let d = a, i = 0; d <= b && i < 4000; d = addDays(d, 1), i++) if (!isOff(d, off)) n++; return n; };

// Các mốc tiến độ đã ghi của một việc: từ báo cáo ngày, cộng tiến độ hiện tại ở lần lưu cuối.
export function track(t, ups, now) {
  const at = new Map(); for (const u of ups) if (u.taskId === t.id && isDate(u.date) && u.date <= now) at.set(u.date, pct(u.progress));
  const saved = t.updatedAt ? iso(new Date(t.updatedAt)) : '', last = [saved > now ? now : saved, ...at.keys()].reduce((a, b) => (a > b ? a : b), '') || now;
  at.set(last, pct(t.progress));
  return [...at].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
// Tiến độ của việc vào ngày d. Giữa hai mốc thì nối thẳng; trước mốc đầu thì đi từ 0 ở ngày bắt đầu.
export function progressOn(t, points, d) {
  if (d >= points.at(-1)[0]) return points.at(-1)[1];
  let [a, from] = [addDays(t.start, -1), 0];
  for (const [b, to] of points) { if (d < b) return d <= a ? from : from + ((to - from) * diffDays(a, d)) / diffDays(a, b); if (b > a) [a, from] = [b, to]; else from = to; }
  return from;
}
// Đường kế hoạch và đường thực tế. Việc dài hơn có trọng số lớn hơn; kế hoạch chỉ chạy vào ngày làm việc.
export function curve(tasks, ups, off, now) {
  const list = tasks.filter(real); if (!list.length) return null;
  const from = list.reduce((m, t) => (t.start < m ? t.start : m), now), last = list.reduce((m, t) => (t.end > m ? t.end : m), now), n = Math.min(4000, diffDays(from, last)), to = addDays(from, n);
  const cum = [0]; for (let i = 0; i <= n; i++) cum.push(cum[i] + (isOff(addDays(from, i), off) ? 0 : 1)); // cum[i + 1]: số ngày làm việc tới hết ngày thứ i
  const upTo = (i) => cum[clamp(i + 1, 0, n + 1)];
  const rows = list.map((t) => { const s = diffDays(from, t.start), e = diffDays(from, t.end), w = upTo(e) - upTo(s - 1); return { t, s, e, w, points: track(t, ups, now) }; }), sum = rows.reduce((k, r) => k + (r.w || 1), 0);
  const planned = (r, i) => (r.w ? clamp((upTo(i) - upTo(r.s - 1)) / r.w, 0, 1) : i >= r.e ? 1 : 0) * 100;
  const mean = (f) => rows.reduce((k, r) => k + f(r) * (r.w || 1), 0) / sum;
  const day = (i) => { const d = addDays(from, i); return { d, plan: mean((r) => planned(r, i)), done: d > now ? null : mean((r) => progressOn(r.t, r.points, d)) }; };
  const step = Math.max(1, Math.ceil(n / 180)), here = diffDays(from, now), at = new Set([here, n]); for (let i = 0; i <= n; i += step) at.add(i);
  const days = [...at].sort((a, b) => a - b).map(day), today = days.find((x) => x.d === now);
  return { from, to, days, plan: Math.round(today.plan), done: Math.round(today.done) };
}
export const split = (tasks) => { const n = { done: 0, doing: 0, blocked: 0, todo: 0 }; for (const t of tasks) if (t.status in n) n[t.status]++; return n; };

// Việc nhỏ giao cho người khác được tính là một việc của người đó: bắt đầu cùng công việc, tới hạn riêng của nó (hoặc hạn của công việc). ref: công việc chứa nó.
export const expand = (tasks) => tasks.flatMap((t) => [t, ...subsOf(t).filter((s) => s.memberId && s.memberId !== t.memberId).map((s) => { const end = s.end || t.end; return { id: `${t.id}.${s.id}`, ref: t.id, title: s.title, memberId: s.memberId, start: t.start < end ? t.start : end, end, status: s.done || t.status === 'done' ? 'done' : t.status === 'todo' ? 'todo' : 'doing', progress: s.done ? 100 : 0 }; })]);

const ownerOf = (t, members) => (members.some((m) => m.id === t.memberId) ? t.memberId : '');
// Số việc đang mở của từng người, nhiều nhất trước. Việc chưa giao nằm cuối.
export function load(tasks, members, now) {
  const row = (id, m) => { const list = tasks.filter((t) => isOpen(t) && ownerOf(t, members) === id), n = split(list); return { id, m, ...n, total: list.length, subs: list.filter((t) => t.ref).length, late: list.filter((t) => isDate(t.end) && t.end < now).length }; };
  const none = row('', null);
  return [...members.map((m) => row(m.id, m)).sort((a, b) => b.total - a.total || a.m.name.localeCompare(b.m.name, 'vi')), ...(none.total ? [none] : [])];
}
// Mỗi người bận mấy việc trong từng ngày làm việc sắp tới. Việc trễ hạn vẫn chiếm chỗ: tính từ hôm nay cho phần còn lại của nó.
export function busy(tasks, members, off, now, n = 15) {
  const days = workDays(now, n, off), open = tasks.filter((t) => isOpen(t) && real(t));
  const on = open.map((t) => { const need = Math.max(1, Math.ceil(countWork(t.start, t.end, off) * (1 - pct(t.progress) / 100))); return { t, has: (d, i) => (t.end < now ? i < need : t.start <= d && d <= t.end) }; });
  return { days, rows: members.map((m) => ({ m, cells: days.map((d, i) => on.filter((x) => x.t.memberId === m.id && x.has(d, i)).map((x) => x.t)) })) };
}
// Việc trễ hạn và việc sắp tới hạn. n âm: trễ bấy nhiêu ngày; n dương: còn bấy nhiêu ngày.
export const deadlines = (tasks, now, ahead = 7) => tasks.filter((t) => isOpen(t) && isDate(t.end)).map((t) => ({ t, n: diffDays(now, t.end) })).filter((x) => x.n <= ahead).sort((a, b) => a.n - b.n || (a.t.title < b.t.title ? -1 : 1));
// Ai đã báo cáo ngày nào: 'yes' có báo cáo, 'no' có việc đang mở mà không báo cáo, '' không cần báo cáo. Trước báo cáo đầu tiên của nhóm thì bỏ trống.
export function habit(tasks, ups, members, off, now, n = 10) {
  const days = workDays(now, n, off, -1), first = ups.reduce((m, u) => (u.date < m ? u.date : m), '9999-12-31'), done = new Map(tasks.filter((t) => !isOpen(t)).map((t) => [t.id, track(t, ups, now).at(-1)[0]]));
  return { days, rows: members.map((m) => ({ m, cells: days.map((d) => { const k = ups.filter((u) => u.memberId === m.id && u.date === d).length; return { k, state: k ? 'yes' : d >= first && tasks.some((t) => t.memberId === m.id && t.start <= d && (isOpen(t) || done.get(t.id) > d)) ? 'no' : '' }; }) })) };
}
