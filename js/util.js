// Tiện ích dùng chung: ngày tháng, escape HTML, mã bản ghi.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime());
export const parse = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
// Làm tròn vì ngày đổi giờ mùa hè dài 23 hoặc 25 tiếng.
export const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const monday = (s) => addDays(s, -((parse(s).getDay() + 6) % 7));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Viết tên tháng để không nhầm ngày với tháng: 5 Jan, không phải 05/01.
export const monthYear = (s) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
export const dm = (s) => (isDate(s) ? `${Number(s.slice(8))} ${MONTHS[Number(s.slice(5, 7)) - 1]}` : '');
export const dmy = (s) => (isDate(s) ? `${dm(s)} ${s.slice(0, 4)}` : '');
export const weekday = (s) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][parse(s).getDay()];
export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
// Mã bản ghi cũng là tên file, nên chỉ cho phép ký tự an toàn.
export const safeId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id);
// Đính kèm bằng link: mỗi link một dòng. Chỉ nhận http và https, để link không chạy được mã.
export const splitLinks = (text) => [...new Set(String(text ?? '').split(/\s+/).filter(Boolean))];
export const safeLink = (s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
const KINDS = { x: 'Excel file', w: 'Word file', p: 'PowerPoint file', b: 'PDF or document', f: 'Folder', i: 'Image', v: 'Video' };
export function linkName(s) {
  const u = new URL(s), kind = u.pathname.match(/^\/:([a-z]):\//i)?.[1]?.toLowerCase();
  if (kind) return KINDS[kind] ?? 'SharePoint file';
  let last = u.pathname.split('/').filter(Boolean).at(-1) ?? ''; try { last = decodeURIComponent(last); } catch { /* giữ nguyên */ }
  return /\.[a-z0-9]{2,5}$/i.test(last) ? last : u.hostname.replace(/^www\./, '');
}
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
