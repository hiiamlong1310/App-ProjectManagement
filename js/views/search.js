// Tìm nhanh: mở bằng nút Search ở mọi màn hình, phím Ctrl K hoặc /. Gõ tới đâu ra kết quả tới đó, Enter mở dòng đang chọn.
// Không muốn gõ thì bấm các nút lọc: Overdue, Blocked, từng người... Cách tìm và xếp thứ tự ở js/search.js.
import { esc, dm, num, clamp, fileKind } from '../util.js';
import { store } from '../store.js';
import { STATUSES, nameOf, isLate } from '../model.js';
import { avatar, flash, unsaved, closeDialog } from '../ui.js';
import { canCreate, canUpdate, hasNew } from '../access.js';
import { icon } from '../icons.js';
import { leaveFloat } from '../pickers.js';
import { tagsOf, tagUse, tagKey, tagTone } from '../tags.js';
import { collect, query, wordsOf, parts, clip, byDue, MARKS } from '../search.js';
import { editTask, dailyUpdate, newTask, recent, team, nick, short } from './tasks.js';
import { docNodes, goDoc } from './library.js';

const box = document.createElement('dialog'), touch = matchMedia('(pointer:coarse)').matches, MOST = 60, marks = new Set(), picked = new Set(); // picked: các thẻ đang chọn
box.className = 'finder'; box.setAttribute('aria-label', 'Search');
box.innerHTML = `<div class="fhead">${icon('search')}<input id="look" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="look-list" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" maxlength="200"><button type="button" class="fshut" aria-label="Close" title="Close (Esc)">${touch ? icon('close') : '<kbd>Esc</kbd>'}</button></div>
  <div class="fmarks" role="group" aria-label="Filter by state"></div><div class="fmarks" role="group" aria-label="Filter by person"></div><div class="fmarks ftags" role="group" aria-label="Filter by tag"></div>
  <div class="fbody"><p class="fnone" hidden></p><div id="look-list" role="listbox" aria-label="Results"></div></div>
  <p class="fkeys"><span><kbd>↑</kbd> <kbd>↓</kbd> Move</span><span><kbd>Enter</kbd> Open</span><span class="ffile" hidden><kbd>Ctrl Enter</kbd> <span></span></span><b></b></p><p class="sr" role="status"></p>`;
document.body.append(box);
const input = box.querySelector('#look'), list = box.querySelector('#look-list'), body = box.querySelector('.fbody'), none = box.querySelector('.fnone'), [states, faces, labels] = box.querySelectorAll('.fmarks'), total = box.querySelector('.fkeys>b'), say = box.querySelector('[role=status]');
let places = () => [], items = [], rows = [], at = 0, who = null, all = false, wide = false, from = '', timer;
export const setPlaces = (fn) => { places = fn; }; // các màn hình cũng mở được theo tên

/* ---------- Một dòng kết quả ---------- */
const DOT = ' · ', FACE = { blocked: 'alert', done: 'check' };
const glow = (raw, words) => parts(raw, words).map(([t, on]) => (on ? `<mark>${esc(t)}</mark>` : esc(t))).join('');
const reason = ([label, text], words) => `${label === 'Blocked' ? '' : `${esc(label)}: `}${glow(clip(text, words), words)}`; // việc Blocked đã ghi sẵn trạng thái ở đầu dòng
const tile = (tone, ic) => `<span class="tile ${tone}">${icon(ic)}</span>`;
// Trả về [lớp màu, hình bên trái, dòng dưới, ô cuối].
function look(x, words) {
  if (x.kind === 'task') { // vòng tròn chạy theo %, màu theo trạng thái
    const { t } = x, p = clamp(num(t.progress), 0, 100), more = x.why ? [reason(x.why, words)] : [t.status === 'blocked' && t.blocker ? glow(clip(t.blocker, words), words) : '', t.priority === 'high' ? glow('High priority', words) : '', t.important === 'high' ? glow('Important', words) : ''], tags = tagsOf(t).slice(0, 4).map((n) => `<i class="hash ${tagTone(n)}">${glow(n, words)}</i>`).join(' ');
    return [`job ${t.status}`, `<span class="dial" style="--p:${p}">${FACE[t.status] ? icon(FACE[t.status]) : ''}</span>`, [`<b>${glow(nameOf(STATUSES, t.status), words)}</b>`, ...more, tags].filter(Boolean).join(DOT), `<b class="hp">${p}%</b>`];
  }
  if (x.kind === 'sub') return ['job', tile(x.sub.done ? 't-mint' : 't-lilac', x.sub.done ? 'check' : 'steps'), `Sub task of ${glow(x.t.title, words)}`, `<b class="hp">${x.sub.done ? 'Done' : ''}</b>`];
  if (x.kind === 'doc') {
    const k = x.links[0] && fileKind(x.links[0]);
    return ['', tile(k?.tone ?? 't-butter', k?.icon ?? 'folder'), [glow(['Library', ...x.node.path].join(' › '), words), x.why ? reason(x.why, words) : k?.name ? glow(k.name, words) : ''].filter(Boolean).join(DOT), k ? `<a class="hfile ${k.tone}" href="${esc(x.links[0])}" target="_blank" rel="noopener noreferrer" tabindex="-1" title="Open the file in a new tab">${esc(k.label)}${icon('out')}</a>` : ''];
  }
  return ['', tile(x.tone, x.icon), esc(x.note), ''];
}
function line(x, i, words) {
  const [cls, face, more, end] = look(x, words), m = store.get('members', x.who), late = isLate(x);
  return `<div role="option" id="look-${i}" class="hit ${cls}" data-i="${i}" aria-selected="false">${face}<span class="ht"><span>${x.kind === 'do' ? esc(x.title) : glow(x.title, words)}</span><small>${more}</small></span>${x.who === undefined ? '' : `<span class="hw" title="${esc(m?.name ?? 'Unassigned')}">${avatar(m, true)}<span>${glow(m ? short(m) : 'Unassigned', words)}</span></span><small class="hday${late ? ' late' : ''}"><span class="sr">${late ? 'Overdue since ' : 'Due '}</span>${dm(x.end)}</small>`}${end}</div>`;
}

/* ---------- Tìm và vẽ ---------- */
const load = () => { items = collect({ tasks: store.all('tasks'), updates: store.all('updates'), docs: docNodes(), places: places().map((x) => ({ note: 'Open this screen', ...x })), person: (id) => store.get('members', id), me: store.me }); };
const reset = () => { who = null; marks.clear(); picked.clear(); };
// Chưa gõ gì: việc vừa mở, việc của mình, rồi việc của cả nhóm cho đủ một khung. Việc gần tới hạn nhất đứng trước.
function start() {
  const tasks = new Map(items.filter((x) => x.kind === 'task').map((x) => [x.id, x])), last = recent().map((id) => tasks.get(id)).filter(Boolean).slice(0, 4), rest = [...tasks.values()].filter((x) => x.status !== 'done' && !last.includes(x)).sort(byDue), own = rest.filter((x) => x.mine).slice(0, 8);
  return [['Recently opened', last], ['Your open tasks', own], [own.length ? 'Other open tasks, soonest due first' : 'Open tasks, soonest due first', rest.filter((x) => !x.mine).slice(0, Math.max(0, 9 - last.length - own.length))]];
}
// Dòng gợi ý ở cuối: tìm lại không dùng bộ lọc, hoặc tạo luôn công việc với đúng chữ vừa gõ.
function offers(text, found, free) {
  const out = [];
  if (!found.length && !free) out.push({ kind: 'do', stay: true, title: text ? 'Search without filters' : 'Clear the filters', note: text ? `Look for “${text}” in everything` : 'Start again', icon: 'close', tone: 't-slate', run: () => { reset(); draw(); } });
  if (text.length > 1 && wordsOf(text).length && canCreate() && !found.some((x) => x.kind === 'task' && x.title === text)) out.push({ kind: 'do', title: `New task “${text}”`, note: 'Opens the form with this name', icon: 'plus', tone: 't-lilac', run: () => newTask({ title: text, ...(who === null ? {} : { memberId: who }), tags: [...labels.querySelectorAll('[aria-pressed=true]')].map((b) => b.dataset.tag) }) });
  return out;
}
// keep: dữ liệu phía sau vừa đổi, giữ nguyên dòng đang chọn và chỗ đang cuộn.
function draw(keep) {
  const text = input.value.trim(), words = wordsOf(text), free = who === null && !marks.size && !picked.size, idle = !words.length && free, was = keep && rows[at], r = query(items, { text, who, marks: [...marks], tags: [...picked] }), n = r.rows.length;
  const groups = idle ? start() : [[r.guess ? 'Did you mean' : '', r.rows.slice(0, MOST)], ['', offers(text, r.rows, free)]];
  rows = groups.flatMap(([, l]) => l); let i = 0;
  const html = groups.map(([name, l]) => (l.length ? `<div role="group"${name ? ` aria-label="${name}"` : ''}>${name ? `<h3 aria-hidden="true">${name}</h3>` : ''}${l.map((x) => line(x, i++, words)).join('')}</div>` : ''));
  list.innerHTML = html.join(n > MOST ? `<p class="fmore" aria-hidden="true">${n - MOST} more. Keep typing to narrow them down.</p>` : '');
  none.hidden = rows.some((x) => x.kind !== 'do');
  if (!none.hidden) none.innerHTML = `${icon('search')}${idle ? 'No open tasks yet' : text ? `Nothing matches “${esc(text)}”${free ? '' : ' with these filters'}` : 'No task fits these filters'}`;
  for (const b of states.children) { const k = b.dataset.mark, on = marks.has(k), c = r.marks[k]; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `${b.dataset.name}, ${c}`); b.querySelector('b').textContent = c; b.disabled = !c && !on; }
  for (const b of faces.querySelectorAll('[data-who]')) b.setAttribute('aria-pressed', b.dataset.who === who);
  for (const b of labels.querySelectorAll('[data-tag]')) { const k = tagKey(b.dataset.tag), on = picked.has(k), c = r.tags[k] ?? 0; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `Tag ${b.dataset.tag}, ${c}`); b.querySelector('b').textContent = c; b.disabled = !c && !on; }
  total.textContent = idle ? '' : `${n} result${n === 1 ? '' : 's'}`;
  clearTimeout(timer); timer = setTimeout(() => { say.textContent = idle ? '' : r.guess ? `No exact match, ${n} similar` : n ? total.textContent : 'No results'; }, 500);
  point(Math.max(0, was ? rows.findIndex((x) => x.kind === was.kind && x.id === was.id && x.title === was.title) : 0), !keep);
}
const updatable = (x) => !!x?.t && canUpdate(x.t); // ghi được báo cáo ngày ngay từ khung tìm
// Đánh dấu một dòng. Con trỏ vẫn nằm ở ô tìm nên gõ tiếp được ngay.
function point(i, show = true) {
  const els = list.querySelectorAll('.hit'); at = i; els.forEach((el, n) => el.setAttribute('aria-selected', n === i));
  if (els[i]) input.setAttribute('aria-activedescendant', els[i].id); else input.removeAttribute('aria-activedescendant');
  const more = rows[i]?.links?.length ? 'Open the file' : updatable(rows[i]) ? 'Add update' : '', hint = box.querySelector('.ffile'); hint.hidden = !more; hint.lastElementChild.textContent = more;
  if (show) { if (i) els[i].scrollIntoView({ block: 'nearest' }); else body.scrollTop = 0; }
}
function people() {
  const [top, rest] = team(all ? 99 : 6), alone = items.some((x) => x.kind === 'task' && !store.get('members', x.who) && x.status !== 'done'), one = (id, face, name, full = '') => `<button type="button" data-who="${esc(id)}"${full ? ` title="${esc(full)}"` : ''}>${face}<span>${esc(name)}</span></button>`;
  faces.innerHTML = top.length + rest.length > 1 ? `${top.map((m) => one(m.id, avatar(m, true), nick(m), m.name)).join('')}${alone ? one('', avatar(null, true), 'Unassigned') : ''}${rest.length ? `<button type="button" class="more">+${rest.length} more</button>` : ''}` : '';
}
// Thẻ hay dùng hiện sẵn, kèm số việc sẽ còn lại khi bấm. Thẻ đang chọn luôn hiện.
function tagChips() {
  const use = tagUse(store.all('tasks')), few = use.filter((x, i) => wide || i < 8 || picked.has(x.key));
  for (const k of picked) if (!use.some((x) => x.key === k)) picked.delete(k);
  labels.innerHTML = `${few.map((x) => `<button type="button" class="${tagTone(x.name)}" data-tag="${esc(x.name)}"><span class="hash">${esc(x.name)}</span><b></b></button>`).join('')}${few.length < use.length ? `<button type="button" class="more">+${use.length - few.length} more</button>` : ''}`;
}

/* ---------- Mở, chọn, đóng ---------- */
export const searchTag = (tag) => openSearch(tag); // bấm vào thẻ trên công việc: mọi việc có thẻ đó
export function openSearch(tag) {
  if (box.open) { box.close(); return; }
  if (!store.adapter || unsaved('Save or close this form before you search.')) return;
  // Đang gõ dở tên ở nút (+) thì mang chữ đó sang đây: xem việc đó đã có chưa, và không bị mất chữ. Gõ chữ khác thì thay luôn.
  const typed = document.getElementById('add-name')?.value.trim() ?? '';
  leaveFloat(); from = document.activeElement?.id ?? ''; reset(); all = false; wide = false; input.value = typed; if (typeof tag === 'string') picked.add(tagKey(tag)); say.textContent = '';
  input.placeholder = !hasNew() ? 'Search tasks' : innerWidth > 600 ? 'Search tasks, sub tasks, tags and documents' : 'Search tasks and documents'; input.setAttribute('aria-label', input.placeholder);
  states.innerHTML = MARKS.map(([k, name, ic, tone]) => `<button type="button" class="t-${tone}" data-mark="${k}" data-name="${name}">${icon(ic)}${name}<b></b></button>`).join('');
  load(); people(); tagChips(); box.showModal(); draw(); input.focus(); input.select();
}
// more: Ctrl + Enter. Tài liệu thì mở thẳng file, công việc thì mở thẳng form báo cáo ngày.
function pick(x, more) {
  if (!x) return;
  if (x.stay) { x.run(); input.focus(); return; }
  box.close();
  if (more && x.links?.length) { open(x.links[0], '_blank', 'noopener'); return; }
  closeDialog();
  if (more && updatable(x)) dailyUpdate(x.t.id);
  else if (x.kind === 'task') editTask(x.id);
  else if (x.kind === 'sub') { editTask(x.t.id); flash(document.querySelector(`#dlg li[data-id="${CSS.escape(x.id)}"]`) ?? document.getElementById(`dk-${x.t.id}-${x.id}`)?.closest('li'), 'center'); }
  else if (x.kind === 'doc') { goDoc(x.id); location.hash = '#library'; }
  else if (x.run) setTimeout(x.run); // đợi khung này đóng hẳn
  else { location.hash = x.hash; document.getElementById('view').focus({ preventScroll: true }); }
}
// Màn hình phía sau có thể đã vẽ lại trong lúc tìm: tìm nút cũ theo mã để trả con trỏ về đúng chỗ.
box.addEventListener('close', () => { clearTimeout(timer); box.style.height = ''; const now = document.activeElement; if (from && (!now || now === document.body || box.contains(now))) document.getElementById(from)?.focus({ preventScroll: true }); });
store.addEventListener('change', () => { if (box.open) { load(); tagChips(); draw(true); } });

input.addEventListener('input', () => draw());
box.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return; // bộ gõ tiếng Việt, tiếng Hàn đang ghép chữ
  const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key], n = rows.length, plain = !e.ctrlKey && !e.metaKey && !e.altKey;
  if (step) { e.preventDefault(); input.focus(); if (n) point(Math.abs(step) === 1 ? (at + step + n) % n : clamp(at + step, 0, n - 1)); }
  else if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); if (!e.repeat) pick(rows[at], !plain); }
  else if (e.target !== input) { if (plain && e.key.length === 1 && e.key !== ' ') input.focus(); } // đang ở nút lọc mà gõ chữ thì chữ vào ô tìm
  else if (e.key === 'Backspace' && !e.repeat && !input.value && (marks.size || picked.size || who !== null)) { if (picked.size) picked.delete([...picked].at(-1)); else if (who !== null) who = null; else marks.delete([...marks].at(-1)); draw(); }
});
list.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); }); // giữ con trỏ ở ô tìm
// Chỉ tính khi chuột thật sự di chuyển: danh sách đổi dưới con trỏ đứng yên thì dòng đang chọn không nhảy theo.
list.addEventListener('pointermove', (e) => { const el = e.pointerType === 'mouse' && (e.movementX || e.movementY) && e.target.closest('.hit'); if (el && Number(el.dataset.i) !== at) point(Number(el.dataset.i), false); });
list.addEventListener('click', (e) => { if (e.target.closest('a')) { box.close(); return; } const el = e.target.closest('.hit'); if (el) pick(rows[el.dataset.i]); });
for (const g of [states, faces, labels]) g.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.matches('.more')) { if (g === faces) { all = true; people(); faces.children[6].focus(); } else { wide = true; tagChips(); labels.children[8]?.focus(); } } else if (b.dataset.tag) { const k = tagKey(b.dataset.tag); if (!picked.delete(k)) picked.add(k); } else if (b.dataset.mark) { if (!marks.delete(b.dataset.mark)) marks.add(b.dataset.mark); } else who = who === b.dataset.who ? null : b.dataset.who;
  draw(); if (e.detail && !touch) input.focus(); // bấm bằng chuột: gõ tiếp được ngay. Điện thoại: không bật bàn phím lên
});
// Bấm ra ngoài khung thì đóng. Kéo chuột chọn chữ rồi thả ở ngoài thì không.
const outside = (e) => { const r = box.getBoundingClientRect(); return e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
let away = false; box.addEventListener('pointerdown', (e) => { away = outside(e); }); box.addEventListener('click', (e) => { if (away && outside(e)) box.close(); });
box.querySelector('.fshut').onclick = () => box.close();
// Điện thoại: bàn phím hiện lên thì khung tìm thu lại vừa phần còn thấy.
if (touch && window.visualViewport) visualViewport.addEventListener('resize', () => { if (box.open && innerWidth <= 600) box.style.height = `${visualViewport.height}px`; });

addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.shiftKey && !e.altKey && (e.code === 'KeyK' || e.key?.toLowerCase() === 'k')) { if (store.adapter) { e.preventDefault(); if (!e.repeat) openSearch(); } return; }
  // Ở Library phím / dành cho ô tìm tài liệu (xem library.js).
  if (e.key === '/' && !mod && !e.altKey && !document.querySelector('dialog[open]') && !document.getElementById('lib-q') && !e.target.closest?.('input:not([type=checkbox]),textarea,select')) { e.preventDefault(); openSearch(); }
});
