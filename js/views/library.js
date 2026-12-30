// Tab Library: sơ đồ nhánh tài liệu, các ô nối với nhau từ trái sang phải. Bấm một ô để xem link và thông tin.
// Member chỉ đề xuất (nằm ở ask của từng ô), Supervisor hoặc Admin duyệt. Luật thật ở supabase/schema.sql.
import { esc, newId, splitLinks, safeLink, fileKind, clamp, dmy, iso } from '../util.js';
import { store } from '../store.js';
import { form, quick, tagFor, pill, avatar, plus, calm, flash, linkProblem } from '../ui.js';
import { access, isManager, hasNew } from '../access.js';
import { icon } from '../icons.js';
import { suggest, closeFloat } from '../pickers.js';
import { buildTree, branchOf, above, rootsOf, layout, elbow, findDocs, linksOf } from '../tree.js';
import { head, group, isBrief, oldDb } from './tasks.js';

const KEY = 'pm-tree', lib = { at: '', shut: null, zoom: 0, tall: 0, goal: '', hold: '', aim: '', until: 0, look: false };
let nodes = new Map(), now_ = null; // now_: sơ đồ đang hiện (chỗ của từng ô), để lần vẽ sau các ô trượt từ chỗ cũ
const redraw = () => store.dispatchEvent(new Event('change'));
const who = (id) => store.get('members', id)?.name ?? 'Someone', now = () => new Date().toISOString(), many = (n, word, end = 's') => `${n} ${word}${n === 1 ? '' : end}`;
const fresh = (d) => d?.ask?.kind === 'add'; // ô mới còn chờ duyệt: chỉ người gửi và người duyệt thấy
const tree = () => buildTree(store.all('library'), (d) => !fresh(d) || isManager() || d.ask.by === access.memberId);
// Các đề xuất đang chờ, cũ nhất trước. Ô mới nằm dưới ô mới thì gộp thành một lần duyệt.
function waiting(all = nodes) {
  return [...all.values()].filter((n) => n.d.ask && !(fresh(n.d) && fresh(all.get(n.parent)?.d))).map((n) => ({ n, items: fresh(n.d) ? branchOf(all, n.id).filter((x) => fresh(x.d)) : [n] })).sort((a, b) => (a.n.d.ask.at < b.n.d.ask.at ? -1 : 1));
}
export const docNodes = () => (hasNew() ? [...tree().values()] : []); // cho khung tìm nhanh ở views/search.js
export const docsToDecide = () => (hasNew() && isManager() ? waiting(tree()).length : 0);

/* ---------- Thu gọn, mở rộng ---------- */
function shut() {
  if (lib.shut) return lib.shut;
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* trình duyệt chặn lưu */ }
  // Lần đầu mở một sơ đồ lớn thì chỉ mở vài tầng đầu, để nhìn được toàn cảnh.
  const all = [...nodes.values()], deep = all.length <= 40 ? 99 : all.filter((n) => n.depth <= 2).length <= 40 ? 2 : 1;
  return (lib.shut = new Set(Array.isArray(saved) ? saved : all.filter((n) => n.kids.length && n.depth >= deep).map((n) => n.id)));
}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify([...lib.shut].filter((id) => nodes.has(id)))); } catch { /* chỉ nhớ tới khi đóng app */ } };
export function foldDoc(id, on = !shut().has(id)) { if (on) shut().add(id); else shut().delete(id); lib.hold = id; keep(); redraw(); }
export function foldAll(on) { lib.shut = new Set(on ? [...nodes.values()].filter((n) => n.kids.length).map((n) => n.id) : []); lib.zoom = 0; keep(); redraw(); }
// Mở các nhánh trên đường tới ô này, chọn nó và cuộn tới.
export function goDoc(id) { nodes = tree(); if (!nodes.has(id)) return false; for (const p of above(nodes, id)) shut().delete(p); keep(); lib.at = id; lib.goal = id; redraw(); return true; }
export const pickDoc = (id) => { lib.at = lib.at === id ? '' : id; lib.look = true; redraw(); if (lib.at && innerWidth <= 1100) document.querySelector('.docinfo')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); };
export const closeDoc = () => { const id = lib.at; lib.at = ''; redraw(); document.getElementById(`lb-${id}`)?.focus({ preventScroll: true }); };

/* ---------- Vẽ ---------- */
const pen = document.createElement('canvas').getContext('2d'), touch = matchMedia('(pointer:coarse)').matches;
// Mỗi tầng rộng vừa đủ cho tên dài nhất đang hiện ở tầng đó.
function size() {
  const wide = touch ? 14 : 0, S = isBrief() ? { h: touch ? 44 : 34, gx: 40, gy: 6, root: 132 + wide, font: 14, min: 150, max: 380, more: 84 + wide } : { h: 56, gx: 40, gy: 10, root: 148 + wide, font: 15, min: 170, max: 340, more: 92 + wide }, w = []; // cảm ứng: nút (+) to hơn
  pen.font = `600 ${S.font}px "Be Vietnam Pro",system-ui,sans-serif`;
  const need = (d) => Math.ceil(pen.measureText(d.name).width) + S.more + (d.ask ? 28 : 0);
  for (const n of nodes.values()) if (!above(nodes, n.id).some((p) => shut().has(p))) w[n.depth] = Math.max(w[n.depth] ?? S.min, need(n.d));
  return { ...S, wide: (depth) => Math.min(w[depth] ?? S.min, S.max), two: (d) => !isBrief() && need(d) > S.max }; // tên dài hơn một ô thì xuống hai dòng
}
const kindOf = (d) => { const l = linksOf(d); return l.length ? fileKind(l[0]) : null; };
function boxHtml(n, s, first, two) {
  const { d } = n, k = kindOf(d), l = linksOf(d).length, folded = shut().has(n.id), id = esc(n.id), name = esc(d.name);
  const more = l > 1 ? `${l} files` : l ? k.label : n.size ? many(n.size, 'item') : 'No files yet';
  return `<div class="box t-${n.tone}${n.id === lib.at ? ' at' : ''}${fresh(d) ? ' asked' : ''}${two ? ' two' : ''}" data-id="${id}" style="--x:${s.x}px;--y:${s.y}px;--w:${s.w}px"><button id="lb-${id}" class="bx" data-act="doc" data-id="${id}" tabindex="${first ? 0 : -1}" aria-pressed="${n.id === lib.at}" title="${name}">${icon(k?.icon ?? 'folder')}<span><b>${name}</b><small>${more}</small></span>${d.ask ? `<span class="wait" title="Waiting for approval">${icon('clock')}<span class="sr">Waiting for approval</span></span>` : ''}</button>${plus('doc', n.id, `Add a branch under ${d.name}`)}${n.kids.length ? `<button id="lf-${id}" class="foldup" data-act="doc-fold" data-id="${id}" tabindex="-1" aria-expanded="${!folded}" aria-label="${folded ? `Show ${many(n.size, 'item')} under` : 'Hide the items under'} ${name}">${folded ? n.size : icon('minus')}</button>` : ''}</div>`;
}
function chart() {
  const S = size(), L = layout(nodes, shut(), S), at = L.spots.has(lib.at) ? lib.at : '', first = at || [...L.spots.keys()][0];
  const lines = [...L.spots].map(([id, s]) => { const n = nodes.get(id), p = n.parent ? L.spots.get(n.parent) : L.root, x = n.parent ? p.x + p.w : S.root; return `<path class="t-${n.tone}" data-line="${esc(id)}" d="${elbow(x, p.y + S.h / 2, s.x, s.y + S.h / 2)}"/>`; }).join('');
  now_ = { ...L, S };
  return `<div class="stage" style="width:${L.width}px;height:${L.height}px;--h:${S.h}px;--root:${S.root}px"><svg width="${L.width}" height="${L.height}" aria-hidden="true">${lines}</svg>
    <div class="box rootbox" style="--x:0px;--y:${L.root.y}px"><span class="bx">${icon('library')}<b>Library</b></span>${plus('doc', '', 'Add a top branch')}</div>${[...L.spots].map(([id, s]) => boxHtml(nodes.get(id), s, id === first, S.two(nodes.get(id).d))).join('')}</div>`;
}
const when = (at) => (at ? dmy(iso(new Date(at))) : '');
const files = (d) => { const l = linksOf(d); return l.length ? `<ul class="docfiles">${l.map((u) => { const k = fileKind(u); return `<li><a class="${k.tone}" href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(u)}">${icon(k.icon)}<span>${esc(k.name || k.label)}<small>${k.name && k.kind !== 'web' ? esc(k.label) : 'Opens in a new tab'}</small></span>${icon('out')}</a></li>`; }).join('')}</ul>` : ''; };
const pathOf = (n) => (n?.path.length ? n.path.join(' › ') : 'Library');
const placeOf = (id) => (id ? nodes.get(id)?.d.name ?? 'a deleted branch' : 'Library');

/* ---------- Đề xuất ---------- */
const WANT = { add: 'wants to add', edit: 'wants to change', remove: 'wants to delete' }, ASKED = { add: 'Add', edit: 'Change', remove: 'Delete' };
// Từng thay đổi: cũ gạch ngang, mới in đậm.
function changesOf({ n, items }) {
  const { d } = n, { kind, set = {} } = d.ask, tag = (u) => { const k = fileKind(u); return esc(k.name || k.label); };
  if (kind === 'add') return [`Under <b>${esc(placeOf(d.parent))}</b>`, items.length > 1 ? `With ${items.slice(1, 5).map((x) => esc(x.d.name)).join(', ')}${items.length > 5 ? ` and ${items.length - 5} more` : ''}` : '', linksOf(d).length ? linksOf(d).map(tag).join(', ') : ''].filter(Boolean);
  if (kind === 'remove') return [n.size ? `Also deletes ${many(n.size, 'item')} under it` : 'Nothing else is under it'];
  const was = linksOf(d), is = set.links ? linksOf(set) : was;
  return ['name' in set ? `Name: <s>${esc(d.name)}</s> <b>${esc(set.name)}</b>` : '', 'parent' in set ? `Moves from <s>${esc(placeOf(d.parent))}</s> to <b>${esc(placeOf(set.parent))}</b>` : '', ...is.filter((u) => !was.includes(u)).map((u) => `New file: <b>${tag(u)}</b>`), ...was.filter((u) => !is.includes(u)).map((u) => `Removes <s>${tag(u)}</s>`), 'note' in set ? `Description: ${set.note ? `<b>${esc(set.note)}</b>` : '<i>removed</i>'}` : ''].filter(Boolean);
}
const itemsOf = (w, ok) => JSON.stringify((ok || !fresh(w.n.d) ? w.items : [w.n]).map((x) => ({ id: x.id, at: x.d.ask.at })));
function asked(w, inside = false) {
  const { d } = w.n, own = d.ask.by === access.memberId && !isManager(), act = (ok, cls, ic, text) => `<button class="${cls}" data-act="doc-decide" data-n="${ok ? 1 : ''}" data-items="${esc(itemsOf(w, ok))}">${ic && icon(ic)}${text}</button>`;
  return `<li>${inside ? '' : `<p>${own ? `${ASKED[d.ask.kind]} ` : `${avatar(store.get('members', d.ask.by), true)}<span><b>${esc(who(d.ask.by))}</b> ${WANT[d.ask.kind]} `}<button class="link" data-act="doc-go" data-id="${esc(w.n.id)}">${esc(d.name)}</button>${own ? '' : '</span>'}</p>`}<ul>${changesOf(w).map((x) => `<li>${x}</li>`).join('')}</ul><div class="acts">${own ? act(false, '', '', 'Withdraw') : act(false, '', 'close', 'Decline') + act(true, 'primary', 'check', w.items.length > 1 ? `Approve ${w.items.length}` : 'Approve')}</div></li>`;
}
export const decideDocs = (items, ok) => quick(() => store.decideDocs(JSON.parse(items), ok), ok ? 'Approved' : isManager() ? 'Declined' : 'Request withdrawn');

/* ---------- Khung bên phải ---------- */
function detail(n) {
  const { d } = n, ask = d.ask, mine = ask?.by === access.memberId, used = store.all('tasks').filter((t) => (t.links ?? []).some((u) => linksOf(d).includes(safeLink(u)))), w = ask && (isManager() || mine) ? waiting().find((x) => x.items.some((i) => i.id === n.id)) : null;
  return `<div class="dochead"><p class="muted">${esc(pathOf(n))}</p><button class="plus" data-act="doc-close" aria-label="Close" title="Close">${icon('close')}</button></div><h3>${esc(d.name)}</h3>
  ${ask ? `<div class="docask"><p>${icon('clock')}<b>${mine && !isManager() ? 'Your change is' : `${esc(who(ask.by))}’s change is`} waiting for approval</b></p>${w ? `<ul class="docasks">${asked(w, true)}</ul>` : ''}</div>` : ''}
  ${files(d) || '<p class="muted">No files yet. Edit this box to paste a link.</p>'}${d.note ? `<p class="docnote">${esc(d.note)}</p>` : ''}
  ${used.length ? `<p class="lab">Used in ${many(used.length, 'task')}</p><ul class="usedin">${used.slice(0, 5).map((t) => `<li><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button></li>`).join('')}</ul>` : ''}
  <p class="muted by">${esc(`${fresh(d) ? 'Added' : 'Updated'} by ${who(d.updatedBy || d.by)}${d.updatedAt ? `, ${when(d.updatedAt)}` : ''}${d.approvedBy ? `. Approved by ${who(d.approvedBy)}` : ''}`)}</p>
  <p class="acts"><button class="primary" data-act="doc-edit" data-id="${esc(n.id)}"${!isManager() && ask && !mine ? ' disabled title="Someone else’s change is waiting for approval"' : ''}>${icon('edit')}Edit</button></p>`;
}
function overview() {
  const all = waiting(), list = isManager() ? all : all.filter((w) => w.n.d.ask.by === access.memberId), last = isBrief() ? [] : [...nodes.values()].filter((n) => linksOf(n.d).length && !fresh(n.d)).sort((a, b) => ((a.d.updatedAt ?? '') < (b.d.updatedAt ?? '') ? 1 : -1)).slice(0, 6);
  return `${list.length ? `<h3>${isManager() ? 'Waiting for your approval' : 'Your requests'}<span class="count">${list.length}</span></h3><ul class="docasks">${list.map((w) => asked(w)).join('')}</ul>` : ''}
  ${last.length ? `<h3>Recently updated</h3><ul class="recent">${last.map((n) => `<li><button data-act="doc-go" data-id="${esc(n.id)}">${icon(kindOf(n.d).icon)}<span>${esc(n.d.name)}<small>${esc(pathOf(n))}</small></span></button></li>`).join('')}</ul>` : list.length || isBrief() ? '' : '<p class="muted">Select a box to see its files.</p>'}`.trim();
}
export function libraryView() {
  nodes = hasNew() ? tree() : new Map(); if (!nodes.has(lib.at)) lib.at = '';
  const roots = rootsOf(nodes), n = nodes.get(lib.at), side = n ? detail(n) : overview();
  const branches = roots.length ? [group('branches', 'Branches', `<div class="faces">${roots.map((r) => `<button id="opt-b-${esc(r.id)}" class="t-${r.tone}" data-act="doc-go" data-id="${esc(r.id)}" title="${esc(r.d.name)}"><i></i><span>${esc(r.d.name)}</span><small>${r.size}</small></button>`).join('')}</div>`)] : [];
  if (!hasNew()) return `${head('Library')}${oldDb() || '<p class="warn">The Library opens after an admin updates the database.</p>'}`;
  return `${head('Library', ...branches)}
  <div class="libbar"><div class="find">${icon('search')}<input id="lib-q" type="search" placeholder="Search documents" aria-label="Search documents by name, file or description" autocomplete="off" spellcheck="false"><kbd>/</kbd></div>
    <span class="libtools"><button data-act="doc-all" data-n="">Expand all</button><button data-act="doc-all" data-n="1">Collapse all</button><span class="seg"><button data-act="doc-zoom" data-n="-1" aria-label="Zoom out">${icon('minus')}</button><button data-act="doc-zoom" data-n="0" aria-label="Fit to the screen" title="Fit to the screen"><output id="lib-zoom">100%</output></button><button data-act="doc-zoom" data-n="1" aria-label="Zoom in">${icon('plus')}</button></span></span></div>
  <div class="lib${side ? '' : ' solo'}"><div class="tree" data-keep="tree" role="group" aria-label="Document tree with ${many(nodes.size, 'item')}. Use the arrow keys to move between boxes.">${chart()}${nodes.size ? '' : `<p class="empty">The Library is empty. Use (+) next to “Library” to add the first branch${isManager() ? '' : '. A supervisor or an admin approves it'}.</p>`}</div>
  ${side ? `<aside class="docinfo" aria-label="Details">${side}</aside>` : ''}</div>`;
}

/* ---------- Thu phóng, kéo để xem, phím mũi tên, tìm kiếm ---------- */
// Lúc mở thì chữ phải còn đọc được, sơ đồ dài hơn khung thì cuộn. Bấm nút Fit mới thu nhỏ tới khi thấy hết.
const fitTo = (el, least = touch ? .9 : .8) => clamp(Math.min((el.clientWidth - 48) / now_.width, (el.clientHeight - 48) / now_.height), least, 1);
function setZoom(box, z) { lib.zoom = z; box.querySelector('.stage').style.zoom = z; box.querySelector('#lib-zoom').textContent = `${Math.round(z * 100)}%`; }
// Phóng quanh tâm khung đang nhìn, để không bị mất chỗ.
export function zoomDoc(n) {
  const box = document.querySelector('.v-library'), el = box?.querySelector('.tree'); if (!el) return;
  const z = lib.zoom, next = n ? clamp(Math.round((z + n * .1) * 10) / 10, .5, 1.5) : fitTo(el, .5), x = (el.scrollLeft + el.clientWidth / 2) / z, y = (el.scrollTop + el.clientHeight / 2) / z;
  setZoom(box, next); el.scrollTo(x * next - el.clientWidth / 2, y * next - el.clientHeight / 2); closeFloat();
}
// Đưa một ô vào giữa khung nhìn.
function center(box, id, smooth) { const el = box.querySelector('.tree'), s = now_.spots.get(id) ?? { ...now_.root, w: now_.S.root }, z = lib.zoom; el.scrollTo({ left: (s.x + s.w / 2) * z - el.clientWidth / 2, top: (s.y + now_.S.h / 2) * z - el.clientHeight / 2 + 24, behavior: smooth && !calm() ? 'smooth' : 'auto' }); }
// Bấm một ô thì khung bên phải mở ra, sơ đồ hẹp lại: cuộn vừa đủ để ô đó không bị che.
function reveal(box) {
  const el = box.querySelector('.tree'), s = now_.spots.get(lib.at), z = lib.zoom, pad = 20; if (!s) return;
  const near = (from, to, at, room) => (from < at ? from : to > at + room ? to - room : at);
  const left = near((24 + s.x) * z - pad, (24 + s.x + s.w) * z + pad, el.scrollLeft, el.clientWidth), top = near((24 + s.y) * z - pad, (24 + s.y + now_.S.h) * z + pad, el.scrollTop, el.clientHeight);
  if (left !== el.scrollLeft || top !== el.scrollTop) el.scrollTo({ left, top, behavior: calm() ? 'auto' : 'smooth' });
}
const EASE = 'cubic-bezier(.2,.8,.2,1)';
// Vẽ lại: ô cũ trượt từ chỗ cũ sang chỗ mới, ô mới mọc ra từ ô cha, đường nối chạy theo.
export function rememberLibrary(root) {
  const was = now_, tall = root.querySelector('.stage') ? was : null, hold = lib.hold; lib.hold = '';
  return (next) => {
    const el = next.querySelector('.tree'); if (!el || !tall) return;
    const a = was.spots.get(hold), b = now_.spots.get(hold); if (a && b) el.scrollTop += (b.y - a.y) * lib.zoom; // ô vừa bấm đứng yên dưới con trỏ
    if (!lib.goal && Date.now() < lib.until) center(next, lib.aim, true); // màn hình vẽ lại khi đang cuộn dở: cuộn tiếp cho tới nơi
    else if (lib.look) reveal(next);
    lib.look = false;
    if (lib.goal) { const id = lib.goal; lib.goal = ''; lib.aim = id; lib.until = Date.now() + 700; center(next, id, true); const g = next.querySelector(`.box[data-id="${CSS.escape(id)}"]`); g?.querySelector('.bx').focus({ preventScroll: true }); if (g && !calm()) g.animate([{ boxShadow: '0 0 0 5px var(--ring)' }, { boxShadow: '0 0 0 5px var(--ring)', offset: .4 }, { boxShadow: '0 0 0 5px transparent' }], { duration: 1500 }); }
    if (calm() || was.S.h !== now_.S.h) return;
    const start = (id) => { for (let p = id; p; p = nodes.get(p)?.parent) if (was.spots.has(p)) return was.spots.get(p); return was.root; };
    for (const x of next.querySelectorAll('.box[data-id]')) {
      const id = x.dataset.id, s = now_.spots.get(id), o = was.spots.get(id) ?? start(id), born = !was.spots.has(id);
      if (born || o.x !== s.x || o.y !== s.y) x.animate([{ transform: `translate(${o.x}px,${o.y}px)${born ? ' scale(.7)' : ''}`, opacity: born ? 0 : 1 }, { transform: `translate(${s.x}px,${s.y}px)`, opacity: 1 }], { duration: 320, easing: EASE });
    }
    for (const p of next.querySelectorAll('[data-line]')) { const old = root.querySelector(`[data-line="${CSS.escape(p.dataset.line)}"]`)?.getAttribute('d'), d = p.getAttribute('d'); if (!old) p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 }); else if (old !== d) p.animate([{ d: `path("${old}")` }, { d: `path("${d}")` }], { duration: 320, easing: EASE }); }
  };
}
const search = (input, list) => suggest(input, (q) => { const hits = findDocs(q, nodes); return list(hits, input.value.trim()); }, {
  label: 'Search results', first: true, choose: (r) => { input.value = ''; if (r.id) goDoc(r.id); else editDoc('', { name: r.add }); },
});
export function bindLibrary(root) {
  const el = root.querySelector('.tree'); if (!el) return;
  if (lib.tall !== now_.S.h) { lib.tall = now_.S.h; lib.zoom = 0; } // gạt Summary: cỡ ô đổi nên xếp vừa khung lại từ đầu
  setZoom(root, lib.zoom || fitTo(el)); if (root.classList.contains('play')) { const id = lib.goal; lib.goal = ''; if (id) { center(root, id); requestAnimationFrame(() => { const g = root.querySelector(`.box[data-id="${CSS.escape(id)}"]`); g?.querySelector('.bx').focus({ preventScroll: true }); flash(g); }); } else el.scrollTo(0, Math.max(0, (now_.root.y + now_.S.h / 2) * lib.zoom - el.clientHeight / 2 + 24)); }
  // Không có kết quả thì gợi ý thêm ô mới với đúng chữ vừa gõ.
  search(root.querySelector('#lib-q'), (hits, text) => (hits.length ? hits.slice(0, 8).map((n) => ({ id: n.id, t: n.d.name, more: [pathOf(n), linksOf(n.d).map((u) => fileKind(u).name || fileKind(u).label).slice(0, 2).join(', ') || String(n.d.note ?? '').slice(0, 90)].filter(Boolean).join(' · '), ic: kindOf(n.d)?.icon ?? 'folder' })) : [{ add: text, t: `No document matches “${text}”`, more: 'Add it as a new branch', ic: 'plus' }]));
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button || e.target.closest('.box')) return;
    const x = e.clientX + el.scrollLeft, y = e.clientY + el.scrollTop, stop = new AbortController(), o = { signal: stop.signal }; e.preventDefault(); el.classList.add('pan');
    addEventListener('pointermove', (ev) => { el.scrollLeft = x - ev.clientX; el.scrollTop = y - ev.clientY; }, o);
    for (const k of ['pointerup', 'pointercancel', 'blur']) addEventListener(k, () => { stop.abort(); el.classList.remove('pan'); }, o);
  });
  el.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); zoomDoc(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const id = e.target.closest?.('.box')?.dataset.id, n = nodes.get(id);
    if (e.key === '+' || e.key === '=' || e.key === '-') { e.preventDefault(); zoomDoc(e.key === '-' ? -1 : 1); return; }
    if (!n || !e.key.startsWith('Arrow')) return; e.preventDefault();
    const to = (x) => { const b = x && root.querySelector(`#lb-${CSS.escape(x)}`); if (!b) return; root.querySelectorAll('.bx[tabindex="0"]').forEach((y) => { y.tabIndex = -1; }); b.tabIndex = 0; b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
    if (e.key === 'ArrowRight') { if (n.kids.length && shut().has(id)) foldDoc(id, false); else to(n.kids[0]); }
    else if (e.key === 'ArrowLeft') { if (n.kids.length && !shut().has(id)) foldDoc(id, true); else to(n.parent); }
    else { const s = now_.spots.get(id), dir = e.key === 'ArrowDown' ? 1 : -1, near = [...now_.spots].filter(([, p]) => p.x === s.x && (p.y - s.y) * dir > 0).sort((a, b) => (a[1].y - b[1].y) * dir)[0]; to(near?.[0]); }
  });
}
addEventListener('keydown', (e) => { if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || e.target.closest?.('input:not([type=checkbox]),textarea,select')) return; const q = document.getElementById('lib-q'); if (q) { e.preventDefault(); q.focus(); q.select(); } });

/* ---------- Thêm và sửa ---------- */
// Gõ tên, hoặc dán link: tên lấy từ tên file trong link.
export function docName(text) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean), links = words.map(safeLink).filter(Boolean), k = links[0] && fileKind(links[0]);
  return { links, name: (words.filter((w) => !safeLink(w)).join(' ') || (k ? (k.kind === 'web' ? k.name || k.label : (k.name || k.label).replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ')) : '')).slice(0, 200) };
}
const propose = (d, kind, set) => ({ ...d, ask: { kind, by: access.memberId, at: now(), ...(set ? { set } : {}) } });
export async function addDoc(parent, text) {
  const d = { id: newId('l'), parent, note: '', ...docName(text), by: store.me }; shut().delete(parent); keep();
  await store.save('library', isManager() ? d : propose(d, 'add')); return d.id;
}
export function editDoc(id, p = {}) {
  const old = store.get('library', id); nodes = tree(); if (id && !old) return;
  const boss = isManager(), ask = old?.ask, tag = old ? tagFor('library', id) : () => undefined, d = old ?? { id: newId('l'), parent: '', name: '', note: '', links: [], by: store.me, ...p }, cur = !boss && ask?.kind === 'edit' ? { ...d, ...ask.set } : d; // Member sửa tiếp đề xuất đang chờ của mình
  const under = new Set(old ? branchOf(nodes, id).map((n) => n.id) : []), n = under.size - 1, base = ({ ask: _, ...x }) => x;
  // Nhánh mới của mình chờ duyệt thì đặt được dưới nhánh mới khác của mình; ngoài ra chỉ chọn được nhánh đã duyệt.
  const places = [['', 'Library (top branch)'], ...[...nodes.values()].filter((x) => !under.has(x.id) && (!fresh(x.d) || (!boss && (!old || fresh(old))))).map((x) => [x.id, `${'\u2003'.repeat(x.depth)}${x.d.name}`])];
  form({
    title: old ? 'Edit document' : 'Add to the Library', saveLabel: boss ? (old ? 'Save' : 'Add') : 'Send for approval', done: boss ? (old ? 'Saved' : 'Added to the Library') : 'Sent for approval',
    fields: [
      ...(boss ? [] : [{ type: 'html', html: '<p class="tip">A supervisor or an admin approves every change to the Library. You can withdraw yours until then.</p>' }]),
      { name: 'name', label: 'Name', value: cur.name, required: true, auto: 'off' }, { name: 'parent', label: 'Under', type: 'select', options: places, value: cur.parent },
      { name: 'links', label: 'Links to files or folders', type: 'links', value: cur.links }, { name: 'note', label: 'Description (optional)', type: 'area', value: cur.note, rows: 3 },
    ],
    check: (v) => linkProblem(v.links),
    onSave: async ({ links, ...v }, force) => {
      const next = { ...v, links: splitLinks(links) }, same = (k) => JSON.stringify(next[k]) === JSON.stringify(d[k] ?? (k === 'links' ? [] : '')), set = Object.fromEntries(Object.entries(next).filter(([k]) => !same(k))), wait = old && !fresh(old);
      if (boss) await store.save('library', { ...d, ...next }, tag(force));
      else if (!wait) await store.save('library', propose({ ...d, ...next }, 'add'), tag(force));
      else if (Object.keys(set).length || ask) await store.save('library', Object.keys(set).length ? propose(base(d), 'edit', set) : base(d), tag(force)); // sửa về như cũ thì coi như rút đề xuất
      shut().delete(next.parent); keep(); lib.at = d.id; lib.goal = d.id; redraw();
    },
    onDelete: !old || (!boss && (ask?.kind === 'remove' || fresh(old))) ? null : boss ? async () => { for (const x of branchOf(nodes, id).reverse()) if (x.id === id || !store.adapter.decideDocs) await store.remove('library', x.id, x.id === id ? tag() : undefined); } : () => store.save('library', propose(base(d), 'remove'), tag()),
    del: boss ? ['Delete', n > 0 ? `Click again to delete this and ${many(n, 'item')} under it` : 'Click again to delete', 'Deleted'] : ['Ask to delete', 'Click again to send', 'Request sent. A supervisor or an admin will decide'],
  });
}
