// Tìm nhanh công việc, việc nhỏ, tài liệu và màn hình theo chữ đang gõ. Không đụng tới giao diện để dễ kiểm tra; phần hiển thị ở views/search.js.
import { dm, today, addDays, diffDays, isDate, fileKind } from './util.js';
import { STATUSES, nameOf, isLate, subsOf } from './model.js';
import { linksOf } from './tree.js';
import { tagsOf, tagKey } from './tags.js';

// Bỏ dấu cả chuỗi một lần: nhanh, nhưng độ dài có thể đổi nên muốn tô chữ thì dùng parts() ở dưới.
const flat = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const CUT = /[^\p{L}\p{N}\p{M}]+/u, LETTER = /[\p{L}\p{N}\p{M}]/u;
const key = (s) => flat(s).split(CUT).filter(Boolean).join(' '); // chỉ còn các từ, cách nhau một dấu cách
export const wordsOf = (text) => [...new Set(key(text).split(' ').filter(Boolean))].slice(0, 8);
// Các từ gõ liền sau dấu #: chỉ tìm trong thẻ.
const hashOf = (text) => new Set([...flat(text).matchAll(/#([\p{L}\p{N}]+)/gu)].map((m) => m[1]));
// Vị trí của một từ: ưu tiên chỗ bắt đầu một từ. Mới gõ 1-2 chữ thì chỉ tính chỗ bắt đầu, để không khớp tràn lan.
function spot(s, w) {
  let any = -1;
  for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) { if (!i || !LETTER.test(s[i - 1])) return [i, true]; if (any < 0) any = i; }
  return any < 0 || w.length < 3 ? null : [any, false];
}

/* ---------- Gom dữ liệu. n, w, g, p, f: chữ đã bỏ dấu của tên, người (tài liệu: loại file), thẻ, nơi chứa và các nhãn (trạng thái, hạn...) ---------- */
// unit: một phần việc của một người, giống cách tính ở Report: công việc, và việc nhỏ giao cho người khác. Bộ lọc chỉ xét những dòng này.
export function collect({ tasks, updates = [], docs = [], places = [], person = () => null, me = '', day = today() }) {
  const called = (id) => person(id)?.name ?? '', said = new Map(), out = [];
  for (const u of updates) { const l = said.get(u.taskId); if (l) l.push(u); else said.set(u.taskId, [u]); }
  const files = (x) => linksOf(x).map((u) => { const k = fileKind(u); return ['File', k.name || k.label]; });
  const labels = (x) => `${nameOf(STATUSES, x.status)} ${x.status === 'todo' ? 'todo' : ''} ${isLate(x, day) ? 'overdue late' : ''} ${isDate(x.end) ? `due ${dm(x.end)} ${{ 0: 'today', 1: 'tomorrow' }[diffDays(day, x.end)] ?? ''}` : ''} ${me && x.who === me ? 'me my mine' : ''}`;
  for (const t of tasks) {
    const x = { kind: 'task', id: t.id, t, title: t.title, who: t.memberId, status: t.status, end: t.end, unit: true, mine: !!me && t.memberId === me };
    out.push(Object.assign(x, { n: key(t.title), w: key(called(t.memberId) || 'Unassigned'), g: key(tagsOf(t).join(' ')), tags: tagsOf(t).map(tagKey), p: '', f: key(`${labels(x)} ${t.priority === 'high' ? 'high priority' : ''} ${t.important === 'high' ? 'important' : ''} ${Object.keys(t.asks ?? {}).length ? 'waiting for approval' : ''}`),
      more: () => [['Blocked', t.status === 'blocked' && t.blocker], ['Note', t.note], ...(said.get(t.id) ?? []).sort((a, b) => (a.date < b.date ? 1 : -1)).flatMap((u) => [[dm(u.date), u.done], [`${dm(u.date)}, issue`, u.issue], ...files(u)]), ...files(t)] }));
    for (const s of subsOf(t)) {
      const other = s.memberId && s.memberId !== t.memberId ? s.memberId : '', y = { kind: 'sub', id: s.id, t, sub: s, title: s.title, who: other || t.memberId, status: s.done || t.status === 'done' ? 'done' : t.status === 'todo' ? 'todo' : 'doing', end: s.end || t.end, unit: !!other };
      out.push(Object.assign(y, { mine: !!me && y.who === me, n: key(s.title), w: key(called(other)), p: key(`${t.title} ${called(t.memberId)}`), f: key(labels(y)) }));
    }
  }
  for (const n of docs) { const l = linksOf(n.d); out.push({ kind: 'doc', id: n.id, node: n, links: l, title: n.d.name, n: key(n.d.name), w: key(l.map((u) => fileKind(u).label).join(' ')), p: key(n.path.join(' ')), f: '', more: () => [...files(n.d), ['About', n.d.note]] }); }
  for (const g of places) out.push({ kind: 'go', id: g.title, ...g, n: key(`${g.title} ${g.also ?? ''}`) });
  return out;
}
// Ghi chú, tên file và báo cáo ngày chỉ được bỏ dấu khi cần tới, rồi giữ lại cho lần gõ sau.
const deep = (x) => (x.m ??= (x.more?.() ?? []).filter(([, v]) => v).map(([label, v]) => [label, String(v), flat(v)]));

/* ---------- Chấm điểm: mọi từ đều phải có mặt. Tên > người, thẻ > nhãn > nơi chứa > ghi chú ---------- */
const POINTS = { n: [10, 7], w: [8, 5], g: [8, 5], f: [6, 0], p: [5, 4] }, LESS = { sub: .4, doc: 6 }; // cùng khớp như nhau thì công việc đứng trước tài liệu
function rate(x, words, hash) {
  if (hash.size && (!x.g || [...hash].some((w) => !spot(x.g, w)?.[1]))) return null;
  if (x.kind === 'go') return words.every((w) => spot(x.n, w)?.[1]) ? { pts: -100 } : null;
  let sum = 0, own = x.kind === 'task', why = null;
  for (const w of words) {
    let best = 0;
    for (const k in POINTS) { const at = x[k] && spot(x[k], w), v = at ? POINTS[k][at[1] ? 0 : 1] : 0; if (v > best) best = v; if (v && (k === 'n' || k === 'w')) own = true; }
    if (!best) { const m = deep(x).find(([, , s]) => spot(s, w)); if (!m) return null; best = 3; own = true; why ??= m; }
    sum += best;
  }
  if (!own) return null; // việc nhỏ, tài liệu: gõ tên công việc hay nhánh cha thì chỉ hiện chính nó, không kéo theo mọi thứ bên trong
  const all = words.join(' ');
  return { pts: sum / words.length + (x.n === all ? 8 : x.n.startsWith(all) ? 5 : words.length > 1 && x.n.includes(all) ? 3 : 0) - (LESS[x.kind] ?? 0) - (x.status === 'done' ? 1.5 : 0), why };
}
// Số lỗi gõ ít nhất giữa chữ đang gõ và phần đầu của một từ: thừa, thiếu, sai một chữ hoặc đảo hai chữ liền nhau.
function slips(w, t) {
  let a = [], b = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= w.length; i++) {
    const c = [i];
    for (let j = 1; j <= t.length; j++) { c[j] = Math.min(b[j] + 1, c[j - 1] + 1, b[j - 1] + (w[i - 1] === t[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && w[i - 1] === t[j - 2] && w[i - 2] === t[j - 1]) c[j] = Math.min(c[j], a[j - 2] + 1); }
    a = b; b = c;
  }
  return Math.min(...b);
}
// Gõ nhầm bao nhiêu chữ so với từ gần nhất. Từ dài được nhầm hai chữ, từ ngắn một, quá mức đó thì coi như không khớp.
const miss = (s, w) => { if (spot(s, w)) return 0; const least = w.length < 4 ? 9 : Math.min(9, ...s.split(' ').filter((t) => t[0] === w[0] && t.length > 2).map((t) => slips(w, t))); return least > (w.length > 7 ? 2 : 1) ? Infinity : least; };
function guess(x, words, hash) {
  if (x.kind === 'go' || (hash.size && !x.g)) return null;
  const sum = words.reduce((n, w) => n + (hash.has(w) ? miss(x.g, w) : Math.min(miss(x.n, w), miss(x.w, w), x.g ? miss(x.g, w) : Infinity)), 0); return sum < Infinity ? { pts: -sum - (LESS[x.kind] ?? 0) / 10 } : null;
}

// Việc lặp lại đã xong nhiều lần thì chỉ giữ lần khớp nhất, bằng nhau thì lần gần nhất. Các lần còn lại xem trong lịch sử của việc đó.
function once(found) {
  const best = new Map(), k = (x) => (x.t?.series && x.status === 'done' ? `${x.kind} ${x.t.series} ${x.sub?.id ?? ''} ${x.who}` : '');
  for (const x of found) { const id = k(x), b = id && best.get(id); if (id && (!b || (x.pts ?? 0) > (b.pts ?? 0) || ((x.pts ?? 0) === (b.pts ?? 0) && x.end > b.end))) best.set(id, x); }
  return best.size ? found.filter((x) => { const id = k(x); return !id || best.get(id) === x; }) : found;
}

/* ---------- Bộ lọc bấm sẵn và tìm ---------- */
// [mã, tên, icon, màu, điều kiện]
export const MARKS = [
  ['late', 'Overdue', 'clock', 'rose', (x, day) => isLate(x, day)],
  ['blocked', 'Blocked', 'alert', 'peach', (x) => x.status === 'blocked'],
  ['soon', 'Due in 7 days', 'calendar', 'blue', (x, day) => x.status !== 'done' && isDate(x.end) && x.end >= day && x.end <= addDays(day, 7)],
  ['high', 'High priority', 'flag', 'butter', (x) => x.status !== 'done' && x.kind === 'task' && x.t.priority === 'high'],
  ['star', 'Important', 'star', 'lilac', (x) => x.status !== 'done' && x.kind === 'task' && x.t.important === 'high'],
  ['done', 'Done', 'check', 'mint', (x) => x.status === 'done'],
];
const TEST = Object.fromEntries(MARKS.map(([k, , , , test]) => [k, test]));
const fits = (x, who, marks, tags, day) => (who === null && !marks.length && !tags.length) || (x.unit && (who === null || x.who === who) && marks.every((k) => TEST[k](x, day)) && tags.every((k) => x.tags?.includes(k)));
const early = (a, b) => ((a.end ?? '') < (b.end ?? '') ? -1 : (a.end ?? '') > (b.end ?? '') ? 1 : 0);
// Chưa xong đứng trước và gần hạn trước; đã xong thì mới nhất trước.
export const byDue = (a, b) => { const x = a.status === 'done', y = b.status === 'done'; return x - y || (x ? early(b, a) : early(a, b)); };

// who: mã một người, '' là việc chưa giao, null là mọi người. marks: mã các bộ lọc đang bật. tags: các thẻ đang chọn (dạng tagKey).
// Trả về { rows, guess, marks, tags }: rows đã xếp thứ tự; guess: không có kết quả đúng nên đây là các tên gần giống; marks, tags: mỗi bộ lọc, mỗi thẻ sẽ còn bao nhiêu dòng.
export function query(items, { text = '', who = null, marks = [], tags = [], day = today() } = {}) {
  const words = wordsOf(text), hash = hashOf(text), free = who === null && !marks.length && !tags.length;
  const match = (test) => (words.length ? items.map((x) => { const r = test(x, words, hash); return r && { ...x, ...r }; }).filter(Boolean) : items.filter((x) => x.unit));
  let found = match(rate), guessed = false;
  if (words.length && !found.length) { found = match(guess); guessed = found.length > 0; }
  found = once(found);
  const count = Object.fromEntries(MARKS.map(([k]) => [k, found.filter((x) => fits(x, who, [...new Set([...marks, k])], tags, day)).length])), each = {};
  for (const x of found) if (x.tags?.length && fits(x, who, marks, tags, day)) for (const k of new Set(x.tags)) each[k] = (each[k] ?? 0) + 1;
  const rows = (free ? found : found.filter((x) => fits(x, who, marks, tags, day))).sort((a, b) => (words.length ? b.pts - a.pts || (b.mine ?? 0) - (a.mine ?? 0) : 0) || byDue(a, b));
  return { rows, guess: guessed, marks: count, tags: each };
}

/* ---------- Tô chữ ---------- */
// Cắt chuỗi thành các đoạn [chữ, có khớp không]. Tính theo từng ký tự nên đúng cả khi bỏ dấu làm đổi độ dài.
export function parts(raw, words) {
  const chars = [...String(raw ?? '').normalize('NFC')], from = [], on = [], out = []; let s = '';
  chars.forEach((c, i) => { const f = flat(c); s += f; for (let k = 0; k < f.length; k++) from.push(i); });
  for (const w of words) { const at = spot(s, w); if (at) for (let i = from[at[0]]; i <= from[at[0] + w.length - 1]; i++) on[i] = true; }
  chars.forEach((c, i) => { if (out.length && out.at(-1)[1] === !!on[i]) out.at(-1)[0] += c; else out.push([c, !!on[i]]); });
  return out;
}
// Đoạn văn dài: chỉ lấy khúc có chữ khớp.
export function clip(raw, words, room = 110) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim(); if (text.length <= room) return text;
  const p = parts(text, words), i = p.findIndex(([, on]) => on), at = i < 0 ? 0 : p.slice(0, i).reduce((n, [c]) => n + c.length, 0);
  const cut = at < 40 ? 0 : text.indexOf(' ', at - 32) + 1 || at, end = cut + room;
  return `${cut ? '…' : ''}${end < text.length ? `${text.slice(cut, end).replace(/\s+\S*$/, '')}…` : text.slice(cut)}`;
}
