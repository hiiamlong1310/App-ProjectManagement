// Thẻ (tag) của công việc: gõ gì cũng được. Các cách viết chỉ khác nhau chữ hoa, chữ thường được tính là một thẻ. Không đụng tới giao diện để dễ kiểm tra.
import { num, clamp, plain } from './util.js';
import { isLate } from './model.js';
import { split } from './stats.js';

export const MOST = 10, LONG = 40; // số thẻ của một việc, số ký tự của một thẻ. Sửa thì phải sửa cả tags_ok trong supabase/schema.sql
const tidy = (s) => [...String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').replace(/^[\s#]+/, '').trim()].slice(0, LONG).join('').trim();
export const tagKey = (s) => tidy(s).toLocaleLowerCase('vi');
// Mỗi thẻ giữ một màu tính từ tên, nên ở đâu cũng cùng màu.
const TONES = ['lilac', 'peach', 'blue', 'mint', 'butter', 'rose'];
export const tagTone = (name) => `t-${TONES[[...tagKey(name)].reduce((s, c) => (s * 31 + c.codePointAt(0)) % 9973, 7) % TONES.length]}`;
export const tagsOf = (t) => (Array.isArray(t?.tags) ? t.tags.filter((x) => typeof x === 'string' && tidy(x)) : []);
export const hasTag = (t, name) => { const k = tagKey(name); return tagsOf(t).some((x) => tagKey(x) === k); };
// Mỗi thẻ kết thúc bằng dấu phẩy, chấm phẩy, xuống dòng, hoặc dấu # của thẻ kế tiếp. Trong một thẻ được có dấu cách.
export const splitTags = (text) => String(text ?? '').split(/[,;，；\n]+|\s+(?=#)/).map(tidy).filter(Boolean);
// Thêm thẻ vào danh sách. Thẻ đã từng dùng thì theo đúng cách viết cũ, để thống kê không bị tách đôi.
export function addTags(list, names, known = []) {
  const out = [...list], has = new Set(out.map(tagKey));
  for (const raw of names) { const k = tagKey(raw); if (!k || has.has(k) || out.length >= MOST) continue; has.add(k); out.push(known.find((x) => tagKey(x) === k) ?? tidy(raw)); }
  return out;
}
// Mọi thẻ đang dùng, dùng nhiều đứng trước. Một thẻ viết nhiều kiểu thì lấy kiểu viết hay gặp nhất. test: chỉ đếm các việc này.
export function tagUse(tasks, test = () => true) {
  const all = new Map();
  for (const t of tasks) for (const x of tagsOf(t)) {
    const k = tagKey(x), r = all.get(k) ?? { key: k, n: 0, ways: {} }; all.set(k, r);
    r.ways[tidy(x)] = (r.ways[tidy(x)] ?? 0) + 1; if (test(t)) r.n++;
  }
  return [...all.values()].map(({ key, n, ways }) => ({ key, n, name: Object.keys(ways).reduce((a, b) => (ways[b] > ways[a] ? b : a)) })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'vi', { numeric: true }));
}
// Mọi cách viết đang có của các thẻ được chọn, để máy chủ so đúng từng chữ khi gộp hoặc đổi tên (merge_tags trong supabase/schema.sql).
export function spellings(tasks, names) { const k = new Set(names.map(tagKey)); return [...new Set(tasks.flatMap((t) => tagsOf(t).filter((x) => k.has(tagKey(x)))))]; }
// Các thẻ chỉ khác nhau dấu, khoảng trắng, gạch nối hoặc chữ s ở cuối: gợi ý gộp. use: kết quả của tagUse. Không đoán xa hơn, vì Line A và Line B là hai thẻ khác nhau.
export function alike(use) {
  const all = new Map(); for (const x of use) { const k = plain(x.name).replace(/[^\p{L}\p{N}]+/gu, '').replace(/(?<=[a-z]{3})s$/, ''); if (k) all.set(k, [...(all.get(k) ?? []), x]); }
  return [...all.values()].filter((l) => l.length > 1);
}
// Số liệu theo thẻ cho tab Report: mỗi thẻ có bao nhiêu việc ở từng trạng thái, bao nhiêu việc trễ, xong trung bình bao nhiêu %.
export const tagStats = (tasks, now) => tagUse(tasks).map((x) => {
  const list = tasks.filter((t) => tagsOf(t).some((n) => tagKey(n) === x.key));
  return { ...x, ...split(list), total: list.length, late: list.filter((t) => isLate(t, now)).length, pct: Math.round(list.reduce((s, t) => s + clamp(num(t.progress), 0, 100), 0) / list.length) };
});
