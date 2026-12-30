// Chuông thông báo: danh sách của riêng tài khoản đang đăng nhập, thẻ báo nhanh trong app và thông báo nổi của Windows.
// Máy chủ tạo thông báo (xem supabase/schema.sql); ở đây chỉ hiện, đánh dấu đã đọc và mở đúng chỗ.
import { esc, dm, iso, pad, today, addDays } from '../util.js';
import { store } from '../store.js';
import { PRIORITIES, IMPORTANCE, nameOf } from '../model.js';
import { toast, calm } from '../ui.js';
import { hasNew } from '../access.js';
import { icon } from '../icons.js';
import { float, floating, closeFloat, replace } from '../pickers.js';
import { describe, decide, editTask } from './tasks.js';
import { goDoc } from './library.js';

const bell = document.getElementById('bell'), panel = document.createElement('section'), peek = document.createElement('div');
Object.assign(panel, { className: 'float notes', hidden: true }); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Notifications');
Object.assign(peek, { id: 'peek' }); peek.setAttribute('role', 'status'); document.body.append(panel, peek);
bell.innerHTML = `${icon('bell')}<b class="count" hidden></b>`;

/* ---------- Nội dung từng loại: [màu, icon, ai, làm gì, việc nào, chi tiết] ---------- */
const who = (id, none = 'Someone') => (id ? store.get('members', id)?.name ?? 'Someone' : none), cap = (s) => s.replace(/^./, (c) => c.toUpperCase());
const WORD = { start: 'Start date', end: 'Due date', priority: 'Priority', important: 'Important' };
const value = (k, v) => (k === 'priority' ? nameOf(PRIORITIES, v) : k === 'important' ? nameOf(IMPORTANCE, v) : dm(v)), some = (n, one) => (n > 1 ? `${n} ${one}s, such as` : `the ${one}`);
const ASKS = { dates: ['asks for new dates for', 'the new dates of'], remove: ['asks to delete', 'deleting'], assign: ['wants to hand over', 'the handover of'], sub: ['wants to hand over a sub task of', 'the handover of a sub task of'] };
const asked = (kind) => ASKS[kind.startsWith('sub_') ? 'sub' : kind];
const SAY = {
  assigned: (n) => ['t-blue', 'list', who(n.by), 'gave you the task', n.title, n.end ? `Due ${dm(n.end)}` : ''],
  taken: (n) => ['t-slate', 'arrow', who(n.by), n.now ? `gave ${who(n.now)} your task` : 'took you off the task', n.title],
  changed: (n) => ['t-butter', 'edit', who(n.by), 'changed your task', n.title, Object.keys(n.now).map((k) => `${WORD[k]}: ${value(k, n.was[k])} → ${value(k, n.now[k])}`).join(', ')],
  deleted: (n) => ['t-rose', 'bin', who(n.by), 'deleted the task', n.title, n.sub ? `It had your sub task “${n.sub}”` : ''],
  sub: (n) => ['t-blue', 'steps', who(n.by), `gave you ${some(n.n, 'sub task')}`, n.sub, `In “${n.title}”${n.end ? `, due ${dm(n.end)}` : ''}`],
  subdone: (n) => ['t-mint', 'steps', who(n.by), `finished ${some(n.n, 'sub task')}`, n.sub, `In your task “${n.title}”`],
  ask: (n) => { const t = store.get('tasks', n.ref), a = t.asks[n.ask]; return ['t-peach', 'clock', who(n.by), asked(n.ask)[0], n.title, `${cap(describe(t, n.ask, a))}${a.why ? `. Reason: ${a.why}` : ''}`]; },
  answer: (n) => [n.ok ? 't-mint' : 't-rose', n.ok ? 'check' : 'close', who(n.by), `${n.ok ? 'approved' : 'declined'} ${asked(n.ask)[1]}`, n.title, n.sub ? `Sub task “${n.sub}”` : ''],
  blocked: (n) => ['t-peach', 'alert', who(n.who, 'A task without an assignee'), n.who ? 'is blocked on' : 'is blocked:', n.title, n.why],
  done: (n) => ['t-mint', 'check', who(n.who || n.by), 'finished', n.title],
  late: (n) => ['t-rose', 'clock', who(n.who, 'A task without an assignee'), n.who ? 'is late with' : 'is overdue:', n.title, `Due ${dm(n.end)}`],
  'lib-ask': (n) => ['t-lilac', 'library', who(n.by), 'suggests a Library change:', n.title, 'Waiting for your approval'],
  'lib-answer': (n) => [n.ok ? 't-mint' : 't-rose', n.ok ? 'check' : 'close', who(n.by), `${n.ok ? 'approved' : 'declined'} your Library change:`, n.title, n.n > 1 ? `And ${n.n - 1} more` : ''],
  account: (n) => ['t-lilac', 'user', 'A new account', 'is waiting for approval:', n.title],
};
const on = () => !!store.adapter?.readNotices && hasNew();
// Yêu cầu đã được trả lời hoặc đã thay bằng yêu cầu khác thì không hiện nữa.
const list = () => store.all('notices').filter((n) => SAY[n.kind] && (n.kind !== 'ask' || store.get('tasks', n.ref)?.asks?.[n.ask]?.at === n.askAt)).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 60);
export const unread = () => (on() ? list().filter((n) => !n.read).length : 0);

/* ---------- Mở và đọc ---------- */
const read = (ids) => (ids.length ? store.readNotices(ids).catch(() => {}) : null);
function open(n) {
  closeFloat(); hide(); if (!n.read) read([n.id]);
  if (n.kind.startsWith('lib-')) { goDoc(n.ref); location.hash = '#library'; } else if (n.kind === 'account') location.hash = '#data';
  else if (n.kind !== 'deleted') { if (store.get('tasks', n.ref)) editTask(n.ref); else toast('This task was deleted'); }
}
const clock = (at) => { const d = new Date(at), day = iso(d), m = Math.max(0, Math.round((Date.now() - d) / 6e4)); return day === today() ? (m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`) : day === addDays(today(), -1) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : dm(day); };
const line = (n) => { const [tone, ic, name, verb, title, more] = SAY[n.kind](n); return `<span class="tile ${tone}">${icon(ic)}</span><span class="txt"><span><b>${esc(name)}</b> ${esc(verb)} <b>${esc(title)}</b></span>${more ? `<small>${esc(more)}</small>` : ''}</span>`; };
function draw() {
  const all = list(), left = all.filter((n) => !n.read), dayOf = (n) => { const d = iso(new Date(n.at)); return d >= today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : 'Earlier'; };
  const groups = ['Today', 'Yesterday', 'Earlier'].map((name) => [name, all.filter((n) => dayOf(n) === name)]).filter(([, l]) => l.length), old = panel.querySelector('.nlist')?.scrollTop ?? 0, at = document.activeElement?.id;
  panel.innerHTML = `<div class="nhead"><h2>Notifications</h2>${left.length ? '<button type="button" class="link" id="n-all" data-do="all">Mark all as read</button>' : ''}</div>
  <div class="nlist">${groups.map(([name, l]) => `<h3>${name}</h3><ul>${l.map((n) => `<li class="${n.read ? '' : 'unread'}"><button type="button" class="note" id="n-${esc(n.id)}" data-do="open" data-id="${esc(n.id)}">${line(n)}<time>${clock(n.at)}</time>${n.read ? '' : '<i><span class="sr">Unread</span></i>'}</button>${n.kind === 'ask' ? `<div class="acts"><button type="button" data-do="no" data-id="${esc(n.id)}">${icon('close')}Decline</button><button type="button" class="primary" data-do="yes" data-id="${esc(n.id)}">${icon('check')}Approve</button></div>` : ''}</li>`).join('')}</ul>`).join('') || `<p class="calm">${icon('check')}You are up to date</p>`}</div>
  ${CAN ? `<div class="nfoot"><label class="sw"><input type="checkbox" role="switch" id="n-pop"${popups() ? ' checked' : ''}${Notification.permission === 'denied' ? ' disabled' : ''}><i aria-hidden="true"></i><span>Pop-ups on this computer</span></label><small>${Notification.permission === 'denied' ? 'The browser blocks them. Select the icon left of the address, allow Notifications, then reload.' : 'Shown while the app is open in a tab, even when you work in another program.'}</small></div>` : ''}`;
  panel.querySelector('.nlist').scrollTop = old; if (at && panel.querySelector(`#${CSS.escape(at)}`)) document.getElementById(at).focus({ preventScroll: true }); replace();
}
bell.onclick = () => {
  if (floating(panel)) { closeFloat(); return; }
  hide(); draw(); float(bell, panel, { back: () => bell.focus(), onClose: () => bell.setAttribute('aria-expanded', 'false') }); bell.setAttribute('aria-expanded', 'true'); panel.querySelector('.note,#n-pop')?.focus({ preventScroll: true });
};
panel.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-do]'), n = b && store.get('notices', b.dataset.id); if (!b) return;
  if (b.dataset.do === 'all') read(list().filter((x) => !x.read).map((x) => x.id));
  else if (n && b.dataset.do === 'open') open(n);
  else if (n) { b.parentElement.querySelectorAll('button').forEach((x) => { x.disabled = true; }); await decide({ id: n.ref, n: n.ask, at: n.askAt }, b.dataset.do === 'yes'); if (floating(panel)) { draw(); panel.querySelector('.note')?.focus({ preventScroll: true }); } }
});
panel.addEventListener('keydown', (e) => { const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...panel.querySelectorAll('.note')], i = all.indexOf(document.activeElement); if (step && i >= 0) { e.preventDefault(); all[(i + step + all.length) % all.length].focus(); } });

/* ---------- Thông báo nổi của Windows: chỉ khi app đang mở trong một tab, người dùng tự bật ---------- */
const CAN = typeof Notification === 'function' && isSecureContext && matchMedia('(hover:hover) and (pointer:fine)').matches, KEY = 'pm-popup';
export const popups = () => { try { return CAN && on() && Notification.permission === 'granted' && localStorage.getItem(KEY) === '1'; } catch { return false; } };
panel.addEventListener('change', async (e) => {
  if (e.target.id !== 'n-pop') return; const want = e.target.checked;
  if (want && Notification.permission !== 'granted') await Notification.requestPermission();
  try { localStorage.setItem(KEY, want && Notification.permission === 'granted' ? '1' : ''); } catch { /* chỉ nhớ tới khi đóng app */ }
  if (popups()) popup([{ title: 'Pop-ups are on', body: 'New notifications will appear here.', tag: 'pm-test', go: () => {} }]); draw(); document.getElementById('n-pop')?.focus();
});
let logo = '';
function picture() { // Windows cần ảnh PNG, nên vẽ lại logo của app
  if (logo) return logo; const c = Object.assign(document.createElement('canvas'), { width: 108, height: 108 }), g = c.getContext('2d'); g.scale(3, 3);
  for (const [x, y, w, h, r, color] of [[0, 0, 36, 36, 11, '#c3bcf7'], [7, 9, 15, 5, 2.5, '#fff'], [12, 16, 15, 5, 2.5, '#fff3d1'], [18, 23, 11, 5, 2.5, '#9fdcbc']]) { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = color; g.fill(); }
  return (logo = c.toDataURL('image/png'));
}
function popup(items) {
  for (const x of items) try { const p = new Notification(x.title, { body: x.body, tag: x.tag, icon: picture() }); p.onclick = () => { focus(); p.close(); x.go(); }; } catch { /* trình duyệt không cho thì vẫn còn chuông trong app */ }
}

/* ---------- Thông báo mới tới ---------- */
let timer, shown = []; const hide = () => { clearTimeout(timer); shown = []; peek.replaceChildren(); };
const later = () => { clearTimeout(timer); timer = setTimeout(hide, 6000); };
peek.addEventListener('pointerenter', () => clearTimeout(timer)); peek.addEventListener('pointerleave', later);
function arrive(news) {
  if (!calm()) bell.querySelector('.ic').animate([0, 16, -13, 9, -6, 3, 0].map((a) => ({ transform: `rotate(${a}deg)` })), { duration: 900, easing: 'ease-out' });
  const many = news.length > 3;
  if (popups() && (document.hidden || !document.hasFocus())) { popup(many ? [{ title: `${news.length} new notifications`, body: 'Select to open the list.', tag: 'pm-many', go: () => bell.click() }] : news.map((n) => { const [, , name, verb, title, more] = SAY[n.kind](n); return { title: `${name} ${verb} ${title}`, body: more ?? '', tag: n.id, go: () => open(n) }; })); return; }
  if (floating(panel)) return; // danh sách đang mở thì đã thấy ngay
  peek.innerHTML = `<div class="peek"><button type="button" class="note">${news.length > 1 ? `<span class="tile t-lilac">${icon('bell')}</span><span class="txt"><b>${news.length} new notifications</b><small>Select to open the list</small></span>` : line(news[0])}</button><button type="button" class="plus" aria-label="Close">${icon('close')}</button></div>`;
  shown = news.map((n) => n.id); const [go, x] = peek.querySelectorAll('button'); go.onclick = () => { if (news.length > 1) { hide(); bell.click(); } else open(news[0]); }; x.onclick = hide; later();
}
let seen = null; const mark = (n) => `${n.id} ${n.at}`; // những gì đã có lúc mở app thì không báo nổi nữa
export function updateBell() {
  bell.hidden = !on(); if (bell.hidden) { seen = null; return; }
  const all = list(), left = all.filter((n) => !n.read), b = bell.querySelector('.count');
  b.hidden = !left.length; b.textContent = left.length > 99 ? '99+' : left.length; bell.setAttribute('aria-label', left.length ? `Notifications, ${left.length} unread` : 'Notifications'); bell.title = bell.getAttribute('aria-label');
  const news = seen ? left.filter((n) => !seen.has(mark(n))) : []; seen = new Set([...(seen ?? []), ...all.map(mark)]);
  if (shown.length && !left.some((n) => shown.includes(n.id))) hide(); // đã đọc hoặc đã trả lời ở chỗ khác
  if (floating(panel)) draw(); if (news.length) arrive(news);
}
