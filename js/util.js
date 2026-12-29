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
export const dm = (s) => (isDate(s) ? `${s.slice(8)}/${s.slice(5, 7)}` : '');
export const dmy = (s) => (isDate(s) ? `${dm(s)}/${s.slice(0, 4)}` : '');
export const weekday = (s) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][parse(s).getDay()];
export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const fmt = (n) => num(n).toLocaleString('vi-VN');
export const pct = (n, digits = 1) => `${num(n).toLocaleString('vi-VN', { maximumFractionDigits: digits })}%`;
export const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
// Mã bản ghi cũng là tên file, nên chỉ cho phép ký tự an toàn.
export const safeId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id);
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
