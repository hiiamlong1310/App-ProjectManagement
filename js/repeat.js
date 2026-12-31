// Việc lặp lại: hàng ngày, hàng tuần, hàng tháng. Không đụng tới giao diện để dễ kiểm tra.
// Mọi lần của một chuỗi có chung series (mã của việc đầu tiên), nhờ vậy lịch sử cập nhật nối được với nhau.
// Luật lặp (repeat) chỉ nằm ở việc mới nhất. Tới ngày thì việc đó được chép thành việc mới và luật chuyển sang việc mới. Dừng lặp là bỏ repeat, series vẫn còn.
//   repeat = { every: 'day' | 'week' | 'month', on: [1..7] (tuần, 1 là thứ Hai) hoặc 1..31 (tháng), len: số ngày từ bắt đầu tới hạn, work: tránh ngày nghỉ, day: ngày theo lịch của lần này }
import { addDays, diffDays, isDate, isWeekend, parse, dm, weekday, num, clamp } from './util.js';
import { holidayOn } from './holidays.js';
import { isOff } from './stats.js';

export const EVERY = [['day', 'Every day', 'Daily'], ['week', 'Every week', 'Weekly'], ['month', 'Every month', 'Monthly']];
export const LONGEST = 60; // hạn dài nhất tính từ ngày bắt đầu; sửa thì sửa cả repeat_ok trong supabase/schema.sql
export const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
export const dayNo = (d) => (parse(d).getDay() + 6) % 7 + 1; // 1 là thứ Hai
const monthDays = (d) => { const [y, m] = d.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const repeats = (t) => EVERY.some(([k]) => k === t?.repeat?.every) && !!t.series;
// Luật mới khi vừa bật: theo ngày bắt đầu và ngày hạn đang chọn.
export const newRule = (every, start, end) => ({ every, ...(every === 'week' ? { on: [dayNo(start)] } : every === 'month' ? { on: Number(start.slice(8)) } : {}), len: clamp(diffDays(start, end), 0, LONGEST), work: true });

const hits = (r, d) => (r.every === 'day' ? true : r.every === 'week' ? (r.on ?? []).includes(dayNo(d)) : Number(d.slice(8)) === Math.min(num(r.on) || 1, monthDays(d)));
// Các lần kế tiếp sau lần này: [{ day: ngày theo lịch, start, end }]. until: chỉ tính tới ngày này.
//   work bật: việc hàng ngày bỏ qua ngày nghỉ; việc hàng tuần, hàng tháng rơi vào ngày nghỉ thì dời sang ngày làm việc kế tiếp. Thứ Bảy, Chủ nhật tự chọn trong tuần thì vẫn giữ.
export function turns(t, off, { n = 1, until = '' } = {}) {
  const r = t.repeat, out = []; let last = [r.day, t.start].filter(isDate).sort().at(-1); if (!last) return out;
  for (let d = addDays(last, 1), i = 0; i < 1500 && out.length < n && !(until && d > until); d = addDays(d, 1), i++) {
    if (!hits(r, d)) continue;
    let start = d, end;
    if (r.work) { if (r.every === 'day') { if (isOff(d, off)) continue; } else if (holidayOn(d, off) || (r.every === 'month' && isWeekend(d))) for (let k = 0; k < 40 && isOff(start, off); k++) start = addDays(start, 1); }
    if (start <= last) continue;
    if (until && start > until) break;
    end = addDays(start, clamp(num(r.len), 0, LONGEST));
    if (r.work && end > start) for (let k = 0; k < 40 && isOff(end, off); k++) end = addDays(end, 1);
    out.push({ day: d, start, end }); last = start;
  }
  return out;
}
// Lần cần tạo ngay hôm nay. App không mở vài ngày thì chỉ tạo lần gần nhất, không tạo dồn các lần đã lỡ.
export const dueTurn = (t, now, off) => (repeats(t) ? turns(t, off, { n: Infinity, until: now }).at(-1) ?? null : null);

// Gom việc theo chuỗi, mới nhất trước. head: việc đang giữ luật lặp, trống nếu chuỗi đã dừng.
export function chains(tasks) {
  const all = new Map();
  for (const t of tasks) if (t.series) { const c = all.get(t.series); if (c) c.push(t); else all.set(t.series, [t]); }
  return new Map([...all].map(([k, list]) => { list.sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : a.id < b.id ? 1 : -1)); return [k, { list, head: list.find(repeats) ?? null }]; }));
}
// Bật, sửa hoặc tắt luật lặp của một việc. Bật hoặc đổi luật thì lần kế tiếp luôn sau hôm nay, để không tạo ngay việc cho ngày đã qua.
export function setRepeat({ repeat: old, ...t }, rule, now) {
  if (!rule) return t;
  const { day, ...was } = old ?? {}, same = old && JSON.stringify(order(was)) === JSON.stringify(order(rule));
  return { ...t, series: t.series || t.id, repeat: { ...rule, day: same ? day : [day ?? '', t.start, now].sort().at(-1) } };
}
const order = ({ every, on, len, work }) => ({ every, on, len, work });
/* ---------- Chữ hiện trên màn hình ---------- */
const nth = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const FULL = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const sayRule = (r) => (r.every === 'day' ? (r.work ? 'Every working day' : 'Every day') : r.every === 'week' ? `Every week on ${[...(r.on ?? [])].sort().map((x) => FULL[x - 1]).join(', ')}` : `Every month on the ${nth(num(r.on) || 1)}`);
export const sayDay = (d) => `${weekday(d)} ${dm(d)}`;
