// Sơ đồ nhánh của Library: dựng cây, xếp chỗ từng ô và tìm kiếm. Không đụng tới giao diện để dễ kiểm tra.
import { plain, fileKind, safeLink } from './util.js';

const byName = (a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }) || (a.id < b.id ? -1 : 1);
export const TONES = ['blue', 'mint', 'peach', 'lilac', 'butter', 'rose'];
export const linksOf = (d) => (Array.isArray(d.links) ? d.links : []).map(safeLink).filter(Boolean);

// see: có hiện nhánh này không (nhánh mới còn chờ duyệt chỉ người gửi và người duyệt thấy).
// Trả về Map theo thứ tự hiển thị: { d, id, depth, parent, kids, path, tone, size }. size: số nhánh nằm dưới.
export function buildTree(rows, see = () => true) {
  const all = new Map(rows.filter(see).map((r) => [r.id, r])), under = new Map(), out = new Map();
  const put = (p, r) => { if (!under.has(p)) under.set(p, []); under.get(p).push(r); };
  for (const r of all.values()) put(all.has(r.parent) ? r.parent : '', r); // nhánh cha không còn thì treo ở gốc
  const walk = (parent, depth, path, tone) => {
    let size = 0;
    for (const r of (under.get(parent) ?? []).sort(byName)) {
      if (out.has(r.id)) continue;
      const n = { d: r, id: r.id, depth, parent, kids: [], path, tone: tone ?? tones.get(r.id) ?? 'slate', size: 0 };
      out.set(r.id, n); out.get(parent)?.kids.push(r.id); n.size = walk(r.id, depth + 1, [...path, r.name], n.tone); size += n.size + 1;
    }
    return size;
  };
  // Màu theo thứ tự tạo nhánh gốc, nên thêm nhánh mới không làm đổi màu các nhánh cũ.
  const tones = new Map([...(under.get('') ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((r, i) => [r.id, TONES[i % TONES.length]]));
  walk('', 1, []);
  // Thư mục dùng chung có thể sinh ra vòng lặp (hai máy cùng chuyển nhánh): kéo về gốc để không nhánh nào bị mất.
  for (const r of all.values()) if (!out.has(r.id)) { under.set('', [r]); walk('', 1, []); }
  return out;
}
export const rootsOf = (nodes) => [...nodes.values()].filter((n) => !n.parent);
export const branchOf = (nodes, id) => { const n = nodes.get(id); return n ? [n, ...n.kids.flatMap((k) => branchOf(nodes, k))] : []; };
export const above = (nodes, id) => { const out = []; for (let p = nodes.get(id)?.parent; p; p = nodes.get(p)?.parent) out.unshift(p); return out; };

// Xếp chỗ từ trái sang phải: nhánh con nằm bên phải, ô cha nằm giữa các ô con. shut: các nhánh đang thu gọn.
// wide(tầng): bề ngang các ô ở tầng đó; h: chiều cao ô; gx, gy: khoảng cách ngang, dọc; root: bề ngang ô gốc.
export function layout(nodes, shut, { wide, h, gx, gy, root }) {
  const spots = new Map(); let y = 0, right = root;
  const put = (id, x) => {
    const n = nodes.get(id), w = wide(n.depth), open = n.kids.length > 0 && !shut.has(id); let top = y;
    if (open) { const ys = n.kids.map((k) => put(k, x + w + gx)); top = Math.round((ys[0] + ys.at(-1)) / 2); } else y += h + gy;
    spots.set(id, { x, y: top, w }); right = Math.max(right, x + w); return top;
  };
  const ys = rootsOf(nodes).map((n, i) => { if (i) y += gy; return put(n.id, root + gx); });
  return { spots, root: { x: 0, y: ys.length ? Math.round((ys[0] + ys.at(-1)) / 2) : 0 }, width: right, height: Math.max(h, y - gy) };
}
// Đường nối: ngang, bo góc, dọc, bo góc, ngang. Luôn cùng một dạng nên chuyển động mượt khi các ô đổi chỗ.
export function elbow(x1, y1, x2, y2) {
  const m = Math.round((x1 + x2) / 2), r = Math.min(10, Math.abs(y2 - y1) / 2), s = Math.sign(y2 - y1);
  return `M${x1} ${y1}H${m - r}Q${m} ${y1} ${m} ${y1 + r * s}V${y2 - r * s}Q${m} ${y2} ${m + r} ${y2}H${x2}`;
}

// Tìm không phân biệt dấu. Mọi từ phải có mặt trong tên, tên file, ghi chú hoặc đường dẫn; khớp ở tên xếp trước.
export function findDocs(text, nodes) {
  const words = plain(text).split(/\s+/).filter(Boolean); if (!words.length) return [];
  const score = (n) => {
    const name = plain(n.d.name), files = plain(linksOf(n.d).map((u) => { const k = fileKind(u); return `${k.name} ${k.label}`; }).join(' ')), rest = plain(`${n.d.note ?? ''} ${n.path.join(' ')}`);
    const has = (s) => words.every((w) => s.includes(w));
    return name.startsWith(words.join(' ')) ? 5 : has(name) ? 4 : has(`${name} ${files}`) ? 3 : has(`${name} ${files} ${rest}`) ? (words.some((w) => name.includes(w)) ? 2 : 1) : 0;
  };
  return [...nodes.values()].map((n, i) => ({ n, i, s: score(n) })).filter((x) => x.s).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.n);
}
// Gợi ý trong ô link của công việc: chỉ tài liệu đã được duyệt và có link.
export function docsLike(text, rows) {
  const nodes = buildTree(rows, (d) => d.ask?.kind !== 'add');
  return findDocs(text, nodes).filter((n) => linksOf(n.d).length).slice(0, 6).map((n) => ({ t: n.d.name, more: n.path.join(' › '), ic: fileKind(linksOf(n.d)[0]).icon, links: linksOf(n.d) }));
}
