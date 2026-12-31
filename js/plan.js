// Lịch làm việc trong ngày và thời gian của từng việc. Không đụng tới giao diện để dễ kiểm tra.
// Mỗi người mỗi ngày là một bản ghi plans: { id: '2026-12-31_m1', date, memberId, slots: [{ id, task, sub, from, to }] }.
//   from, to: số phút tính từ 0:00. sub: mã việc nhỏ người khác giao cho, trống nếu là cả công việc.
// need trên công việc: số phút cần để làm xong, không bắt buộc. Không có thì thời gian lấy từ các khối giờ trong lịch.
import { pad, num, clamp, isDate, iso, diffDays } from './util.js';
import { subsOf } from './model.js';

export const STEP = 15, DAY = 1440; // lịch chia theo bước 15 phút
export const LONGEST_NEED = 60000; // 1000 giờ; sửa thì sửa cả member_task_ok trong supabase/schema.sql
export const planId = (day, who) => `${day}_${who}`;
export const clock = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const hoursOf = (from, to) => `${clock(from)} – ${clock(to)}`;
// Thời lượng: "45 min", "2 h", "1 h 30 min". Trên biểu đồ thì dùng hrs: "1.5".
export const spell = (m) => { const n = Math.max(0, Math.round(m)), h = Math.floor(n / 60), r = n % 60; return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`; };
export const hrs = (m) => String(Number((m / 60).toFixed(1)));
export const snap = (m) => Math.round(m / STEP) * STEP;
export const needOf = (t) => clamp(Math.round(num(t?.need)), 0, LONGEST_NEED);

// Thời điểm viết thành một số phút, để so sánh và trừ nhau được qua nhiều ngày.
export const moment = (day, min = 0) => diffDays('2020-01-01', day) * DAY + min;
export const momentOf = (d = new Date()) => moment(iso(d), d.getHours() * 60 + d.getMinutes());

/* ---------- Khối giờ trong một ngày ---------- */
const fine = (s) => s && typeof s.id === 'string' && typeof s.task === 'string' && Number.isInteger(s.from) && Number.isInteger(s.to) && s.from >= 0 && s.from < s.to && s.to <= DAY;
export const slotsOf = (plan) => (Array.isArray(plan?.slots) ? plan.slots.filter(fine) : []);
export const place = (from, len) => { const n = clamp(snap(len), STEP, DAY), a = clamp(snap(from), 0, DAY - n); return { from: a, to: a + n }; }; // dời cả khối
export const stretch = ({ from, to }, edge, at) => (edge === 'from' ? { from: clamp(snap(at), 0, to - STEP), to } : { from, to: clamp(snap(at), from + STEP, DAY) }); // kéo một mép
// Khối chồng giờ nhau thì đứng cạnh nhau. least: khối ngắn vẫn cần chừng này phút chiều cao để đọc được tên.
export function lanes(list, least = 0) {
  const out = []; let group = [], end = -1;
  const close = () => { const of = Math.max(0, ...group.map((g) => g.lane)) + 1; for (const g of group) g.of = of; out.push(...group); group = []; end = -1; };
  for (const s of [...list].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (group.length && s.from >= end) close();
    const used = new Set(group.filter((g) => Math.max(g.to, g.from + least) > s.from).map((g) => g.lane)); let lane = 0; while (used.has(lane)) lane++;
    group.push({ ...s, lane }); end = Math.max(end, s.to, s.from + least);
  }
  close(); return out;
}
// Chỗ trống đầu tiên đủ dài kể từ phút after.
export function freeAt(list, len, after) {
  let at = Math.ceil(after / STEP) * STEP;
  for (const s of [...list].sort((a, b) => a.from - b.from)) { if (s.from - at >= len) break; at = Math.max(at, s.to); }
  return Math.max(0, Math.min(at, DAY - len));
}
// shift: khung giờ làm việc [bắt đầu, kết thúc] của ngày đó, trống là ngày nghỉ.
export const inside = (from, to, shift) => (shift ? Math.max(0, Math.min(to, shift[1]) - Math.max(from, shift[0])) : 0);
// Giờ của một ngày: on là trong giờ làm việc, over là tăng ca. Hai khối chồng nhau thì khoảng chồng chỉ tính một lần.
export function daySum(list, shift) {
  let on = 0, over = 0, last = 0;
  for (const s of [...list].sort((a, b) => a.from - b.from)) { const from = Math.max(s.from, last); if (s.to <= from) continue; const n = inside(from, s.to, shift); on += n; over += s.to - from - n; last = s.to; }
  return { on, over, all: on + over };
}

/* ---------- Khối giờ của mọi người, gắn với công việc ---------- */
// Trả về [{ id, day, who, t, s, from, to, past, ahead }], theo thứ tự thời gian. now: momentOf(). past, ahead: số phút đã làm và số phút còn ở phía trước.
//   Công việc đã xóa thì bỏ. Đã giao cho người khác thì chỉ giữ khối đã bắt đầu, vì phần còn lại không còn là việc của người cũ.
//   Việc đã xong thì phần sau lúc xong không tính là đã làm.
export function blocks(plans, tasks, now) {
  const of = new Map(tasks.map((t) => [t.id, t])), out = [], stopped = (t, s) => (s?.done ? s.doneAt : t.status === 'done' ? t.updatedAt : '');
  for (const p of plans) {
    if (!isDate(p.date)) continue; const at = moment(p.date);
    for (const x of slotsOf(p)) {
      const t = of.get(x.task); if (!t) continue;
      const s = x.sub ? subsOf(t).find((y) => y.id === x.sub) : null, own = t.memberId === p.memberId || (!!s && s.memberId === p.memberId); if (!own && at + x.from >= now) continue;
      const over = t.status === 'done' || !!s?.done, when = over ? stopped(t, s) : '', cut = Math.min(now, when ? momentOf(new Date(when)) : now), a = at + x.from, z = at + x.to;
      out.push({ id: x.id, day: p.date, who: p.memberId, t, s, from: x.from, to: x.to, past: clamp(cut - a, 0, z - a), ahead: over || !own ? 0 : clamp(z - now, 0, z - a) });
    }
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.from - b.from || a.to - b.to));
}
export const byTask = (list) => { const m = new Map(); for (const b of list) { const l = m.get(b.t.id); if (l) l.push(b); else m.set(b.t.id, [b]); } return m; };

/* ---------- Thời gian của một công việc ---------- */
// total: cần bao lâu để xong; done: đã làm được chừng nào; ahead: đã có trong lịch sắp tới; rest: chưa có trong lịch; left = ahead + rest. Việc chưa ghi giờ nào thì total là 0.
//   Đã làm lấy theo số lớn hơn giữa giờ đã qua trong lịch và % tiến độ, vì nhiều việc bắt đầu trước khi có lịch.
export function timeOf(t, list = []) {
  const need = needOf(t), past = list.reduce((n, b) => n + b.past, 0), ahead = list.reduce((n, b) => n + b.ahead, 0);
  if (t.status === 'done') { const total = past || need; return { need, past, total, done: total, ahead: 0, rest: 0, left: 0 }; }
  const total = Math.max(need, past + ahead), done = Math.max(past, Math.min(total - ahead, Math.round((need * clamp(num(t.progress), 0, 100)) / 100)));
  return { need, past, total, done, ahead, rest: total - done - ahead, left: total - done };
}
// Lúc dự kiến xong: cuối khối giờ sau cùng, khi lịch đã đủ chỗ cho cả công việc. passed: đã qua giờ đó mà việc chưa xong.
export function finishOf(t, list = [], now = 0) {
  const last = list.reduce((m, b) => (!m || moment(b.day, b.to) > moment(m.day, m.to) ? b : m), null); if (!last || t.status === 'done' || timeOf(t, list).rest > 0) return null;
  return { id: last.id, day: last.day, at: last.to, passed: moment(last.day, last.to) <= now };
}
// Giờ còn lại của từng người: Map mã người → { ahead, rest, left, blank }. blank: số việc đang mở mà không còn giờ nào phía trước (chưa ghi giờ, hoặc đã dùng hết giờ mà chưa xong).
//   Việc nhỏ giao cho người khác: giờ đã xếp tính cho người làm, phần còn lại vẫn là của người phụ trách công việc.
export function workload(tasks, list) {
  const all = byTask(list), out = new Map(), at = (id) => { let r = out.get(id); if (!r) out.set(id, r = { ahead: 0, rest: 0, left: 0, blank: 0 }); return r; };
  for (const t of tasks) {
    if (t.status === 'done') continue;
    const l = all.get(t.id) ?? [], x = timeOf(t, l), me = at(t.memberId); let given = 0;
    for (const s of subsOf(t)) if (!s.done && s.memberId && s.memberId !== t.memberId) { const n = l.reduce((k, b) => k + (b.who === s.memberId && b.s?.id === s.id ? b.ahead : 0), 0), p = at(s.memberId); given += n; p.ahead += n; if (!n) p.blank++; }
    me.ahead += x.ahead - given; me.rest += x.rest; if (!x.left) me.blank++;
  }
  for (const r of out.values()) r.left = r.ahead + r.rest;
  return out;
}
// Giờ đã xếp của từng người trong các ngày days. shiftOn(ngày): khung giờ làm việc của ngày đó.
export function planned(days, members, list, shiftOn) {
  const at = new Map(); for (const b of list) { const k = planId(b.day, b.who), l = at.get(k); if (l) l.push(b); else at.set(k, [b]); }
  return members.map((m) => { const cells = days.map((d) => { const l = at.get(planId(d, m.id)) ?? []; return { ...daySum(l, shiftOn(d)), list: l }; }), sum = (k) => cells.reduce((n, c) => n + c[k], 0); return { m, cells, on: sum('on'), over: sum('over'), all: sum('all') }; });
}
