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
// Số tuần theo ISO 8601: tuần bắt đầu từ thứ Hai, tuần 1 là tuần có ngày thứ Năm đầu tiên của năm.
export const weekNo = (s) => { const thu = addDays(monday(s), 3); return Math.floor(diffDays(`${thu.slice(0, 4)}-01-01`, thu) / 7) + 1; };
export const isWeekend = (s) => parse(s).getDay() % 6 === 0;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Viết tên tháng để không nhầm ngày với tháng: 5 Jan, không phải 05/01.
export const monthYear = (s) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
export const dm = (s) => (isDate(s) ? `${Number(s.slice(8))} ${MONTHS[Number(s.slice(5, 7)) - 1]}` : '');
export const dmy = (s) => (isDate(s) ? `${dm(s)} ${s.slice(0, 4)}` : '');
export const dates = (a, b) => (a === b ? dm(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} – ${dm(b)}` : `${dm(a)} – ${dm(b)}`);
export const weekday = (s) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][parse(s).getDay()];
export const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
// Mã bản ghi cũng là tên file, nên chỉ cho phép ký tự an toàn.
export const safeId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id);
// Đính kèm bằng link: mỗi link một dòng. Chỉ nhận http và https, để link không chạy được mã.
export const splitLinks = (text) => [...new Set(String(text ?? '').split(/\s+/).filter(Boolean))];
export const safeLink = (s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
// Nhận loại file từ link: mã loại của SharePoint (/:x:/), đuôi file, hoặc địa chỉ Google. Không mở link, chỉ đọc địa chỉ.
const TYPES = { excel: ['Excel', 'sheet', 't-mint'], word: ['Word', 'doc', 't-blue'], slides: ['PowerPoint', 'slides', 't-peach'], pdf: ['PDF', 'doc', 't-rose'], folder: ['Folder', 'folder', 't-butter'], image: ['Image', 'image', 't-lilac'], video: ['Video', 'video', 't-lilac'], note: ['OneNote', 'doc', 't-lilac'], csv: ['CSV', 'sheet', 't-mint'], zip: ['ZIP', 'folder', 't-slate'], text: ['Text', 'doc', 't-slate'], cad: ['CAD', 'doc', 't-blue'], mail: ['Email', 'doc', 't-butter'], gsheet: ['Google Sheet', 'sheet', 't-mint'], gdoc: ['Google Doc', 'doc', 't-blue'], gslides: ['Google Slides', 'slides', 't-butter'], form: ['Form', 'doc', 't-lilac'], file: ['File', 'doc', 't-slate'], web: ['Web page', 'globe', 't-slate'] };
const SHARED = { x: 'excel', w: 'word', p: 'slides', b: 'pdf', f: 'folder', i: 'image', v: 'video', o: 'note', u: 'file', t: 'text' };
const ENDINGS = { excel: 'xlsx xls xlsm xlsb', word: 'docx doc docm rtf', slides: 'pptx ppt pptm ppsx', pdf: 'pdf', image: 'png jpg jpeg gif webp bmp svg heic tif tiff', video: 'mp4 mov avi mkv webm wmv', note: 'one', csv: 'csv', zip: 'zip rar 7z', text: 'txt log md', cad: 'dwg dxf step stp igs iges stl', mail: 'msg eml' };
const GOOGLE = { spreadsheets: 'gsheet', document: 'gdoc', presentation: 'gslides', forms: 'form' };
const byEnding = (name) => { const e = name.match(/\.([a-z0-9]{2,5})$/i)?.[1].toLowerCase(); return e && Object.keys(ENDINGS).find((k) => ENDINGS[k].split(' ').includes(e)); };
export function fileKind(s) {
  const u = new URL(s), say = (k, name = '') => ({ kind: k, label: TYPES[k][0], icon: TYPES[k][1], tone: TYPES[k][2], name });
  const last = (path) => { const x = path.split('/').filter(Boolean).at(-1) ?? ''; try { return decodeURIComponent(x); } catch { return x; } };
  const name = [u.searchParams.get('file'), last(u.searchParams.get('id') ?? ''), last(u.pathname)].find((x) => x && byEnding(x)) ?? '', shared = SHARED[u.pathname.match(/^\/:([a-z]+):\//i)?.[1]?.toLowerCase()];
  if (shared) return say(shared, name);
  if (name) return say(byEnding(name), name);
  if (u.hostname === 'docs.google.com') return say(GOOGLE[u.pathname.split('/')[1]] ?? 'file');
  if (u.hostname === 'forms.office.com' || u.hostname === 'forms.gle') return say('form');
  if (/\/folders\//.test(u.pathname) || (/\/Forms\/[^/]+\.aspx$/i.test(u.pathname) && u.searchParams.get('id'))) return say('folder');
  if (u.hostname === 'drive.google.com' || /^\/:[a-z]+:\//i.test(u.pathname)) return say('file');
  return say('web', u.hostname.replace(/^www\./, ''));
}
// Bỏ dấu để tìm: "lap" khớp với "lắp".
export const plain = (s) => String(s).normalize('NFC').replace(/./gsu, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/đ/gi, 'd').toLowerCase();
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
// "An Nguyễn (Nguyễn Văn An)": phần trong ngoặc là tên đầy đủ hoặc ghi chú, chỗ hẹp chỉ hiện phần bên ngoài.
export const bare = (name) => String(name).replace(/[(（][^)）]*[)）]?/g, ' ').replace(/\s+/g, ' ').trim() || String(name).trim();
// Tên gọi: từ cuối của tên Việt. Từ cuối trong ngoặc cũng có mặt ở ngoài thì đó mới là tên gọi (An, không phải Nguyễn).
export function callName(name) {
  const words = bare(name).split(' '), full = String(name).match(/[(（]([^)）]*)/)?.[1].trim().split(/\s+/).at(-1) ?? '';
  return words.find((w) => plain(w) === plain(full)) ?? words.at(-1);
}
