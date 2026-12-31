import cfg from '../config.js';
import { addDays, today } from './util.js';
import { store } from './store.js';
import { parseShareLink } from './link.js';
import { DemoAdapter } from './adapters/demo.js';
import { FolderAdapter, folderSupported, pickFolder, rememberFolder, recallFolder, forgetFolder } from './adapters/folder.js';
import { GraphAdapter, signIn } from './adapters/graph.js';
import { SupabaseAdapter } from './adapters/supabase.js';
import { toast, message, quick, calm, called } from './ui.js';
import { access, canCreate, isManager, hasNew, hasRepeat } from './access.js';
import * as auth from './auth.js';
import { gate } from './views/login.js';
import { icon } from './icons.js';
import * as T from './views/tasks.js';
import { todayView, bindToday, rememberToday } from './views/today.js';
import * as S from './views/schedule.js';
import { matrixView, bindMatrix, toggleMark } from './views/matrix.js';
import { reportView, bindReport, rememberReport, moveWeek } from './views/report.js';
import * as D from './views/data.js';
import * as L from './views/library.js';
import { openAdd } from './views/add.js';
import { showSubs, tick } from './views/subs.js';
import { updateBell, unread, popups } from './views/bell.js';
import { openSearch, setPlaces, searchTag } from './views/search.js';
import { pickDay, closeFloat, replace } from './pickers.js';
import { remember } from './views/drag.js';
import { planNow } from './hours.js';
import { tagKey } from './tags.js';
import { chains, dueTurn } from './repeat.js';
import { holidays } from './holidays.js';

// Có cấu hình Supabase thì bắt buộc đăng nhập. Bản offline mở từ ổ đĩa không có mạng nên không dùng.
const team = !!cfg.supabase?.url && location.protocol !== 'file:';
document.body.classList.toggle('locked', team);
const view = document.getElementById('view'), side = document.getElementById('opts'), wide = matchMedia('(min-width:1241px)'), full = matchMedia('(min-width:1680px)');
const nav = document.getElementById('nav'), conn = document.getElementById('conn'), dlg = document.getElementById('dlg');
const VIEWS = { today: ['Today | Schedule', todayView, bindToday], kanban: ['Kanban', T.kanbanView, T.bindKanban], gantt: ['Gantt', T.ganttView, T.bindGantt], matrix: ['Eisenhower', matrixView, bindMatrix], report: ['Report', reportView, bindReport], library: ['Library', L.libraryView, L.bindLibrary], data: team ? ['Settings', D.teamView] : ['Data', () => D.dataView(cfg)] };
const NAV = { today: 'Today<span class="and"><i> | </i>Schedule</span>' }; // chỗ hẹp thì xuống dòng, điện thoại chỉ còn chữ Today
const NAV_TONE = { today: 'butter', kanban: 'blue', gantt: 'lilac', matrix: 'rose', report: 'mint', library: 'peach' };
nav.innerHTML = Object.entries(NAV_TONE).map(([k, tone]) => `<a href="#${k}"><span class="tile t-${tone}">${icon(k)}</span><span class="lbl">${NAV[k] ?? VIEWS[k][0]}</span></a>`).join('') + '<i class="glider" hidden></i>';
const glider = nav.querySelector('.glider'), todayLink = nav.querySelector('a'), docsLink = nav.querySelector('[href="#library"]'), create = document.getElementById('new');
create.querySelector('span').innerHTML = icon('plus'); create.onclick = () => T.newTask();
const seek = document.getElementById('seek'), bell = document.getElementById('bell'); seek.innerHTML = icon('search'); seek.onclick = openSearch;
conn.querySelector('.tile').innerHTML = icon(team ? 'users' : 'data'); conn.querySelector('b').textContent = VIEWS.data[0];
// Khung tìm kiếm cũng mở được các màn hình theo tên hoặc theo từ hay dùng.
const ALSO = { today: 'daily progress updates plan calendar hours time overtime', kanban: 'board status', gantt: 'schedule timeline', matrix: 'matrix priority important', report: 'charts workload', library: 'documents files', data: 'data account members working hours overtime holidays backup project merge rename tags' };
setPlaces(() => [...Object.keys(VIEWS).map((k) => ({ title: VIEWS[k][0], icon: k !== 'data' ? k : team ? 'users' : 'data', tone: `t-${NAV_TONE[k] ?? 'slate'}`, hash: `#${k}`, also: ALSO[k] })), ...(canCreate() ? [{ title: 'New task', note: 'Open the form', icon: 'plus', tone: 't-lilac', also: 'add create', run: () => T.newTask() }] : []), ...(bell.hidden ? [] : [{ title: 'Notifications', note: 'Open the list', icon: 'bell', tone: 't-lilac', also: 'bell', run: () => bell.click() }])]);
const mark = (a, on) => { if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); };
let busy = false, pending = false, shown = null;
const setBusy = (v) => { busy = v; if (!v && pending) setTimeout(render); };
const current = () => { const k = location.hash.slice(1); return VIEWS[k] ? k : 'today'; };

function render() {
  if (!store.adapter) return; // còn ở cổng đăng nhập
  if (busy) { pending = true; return; }
  pending = false;
  const key = current(), [, draw, bind] = VIEWS[key], same = key === shown; T.ui.tab = key;
  const at = document.activeElement, focus = same && (view.contains(at) || side.contains(at)) ? at.id : '', typed = focus && at.type === 'search' ? [at.value, at.selectionStart] : null, down = side.scrollTop;
  const settle = !same ? null : key === 'report' ? rememberReport(view) : key === 'library' ? L.rememberLibrary(view) : key === 'today' ? rememberToday(view) : ['kanban', 'matrix'].includes(key) ? remember(view, key === 'matrix') : null;
  const inner = ['#gantt', '.board', '.scroll', ...[...view.querySelectorAll('[data-keep]')].map((e) => `[data-keep=${e.dataset.keep}]`)].map((s) => [s, same ? view.querySelector(s) : null]).map(([s, el]) => [s, el?.scrollLeft, el?.scrollTop]);
  // Mỗi lần vẽ dùng một khung mới để các sự kiện cũ không cộng dồn.
  const box = document.createElement('div'); box.className = `v-${key}${T.isBrief() ? ' brief' : ''}`; box.innerHTML = draw();
  // Đổi tab: màn hình mới trượt nhẹ vào theo đúng chiều của menu.
  if (shown && !same) { const order = Object.keys(VIEWS); box.classList.add('enter'); box.style.setProperty('--from', order.indexOf(key) > order.indexOf(shown) ? '28px' : '-28px'); }
  if (!same) box.classList.add('play'); // vừa mở: biểu đồ và ma trận vẽ từ đầu
  view.replaceChildren(box);
  // Màn hình lớn: mọi lựa chọn nằm gọn trong thanh bên trái.
  const opts = wide.matches ? box.querySelector('.options') : null; side.replaceChildren(...(opts ? [opts] : [])); if (same) side.scrollTop = down;
  bind?.(box, setBusy);
  if (same) { for (const [s, x, y] of inner) { const el = box.querySelector(s); if (el && x !== undefined) { el.scrollLeft = x; el.scrollTop = y; } } if (focus) document.getElementById(focus)?.focus({ preventScroll: true }); } else { closeFloat(); if (key === 'gantt') T.scrollToToday(box); if (shown) scrollTo(0, 0); }
  settle?.(box);
  // Đang gõ ở ô tìm kiếm mà có người khác vừa sửa: giữ nguyên chữ, con trỏ và danh sách kết quả.
  if (typed?.[0]) { const q = document.getElementById(focus); if (q === document.activeElement) { q.value = typed[0]; q.setSelectionRange(typed[1], typed[1]); q.dispatchEvent(new Event('input')); } }
  shown = key; replace(); // khung nổi đang mở bám theo nút của nó
  for (const a of nav.querySelectorAll('a')) mark(a, a.hash === `#${key}`);
  glide();
  document.getElementById('project').textContent = store.project.name;
  header();
}
// Ô nền của mục đang chọn trượt giữa các mục trong menu.
function glide() {
  const a = nav.querySelector('a[aria-current]'), first = glider.hidden;
  if (!a) { glider.hidden = true; return; }
  if (first) glider.style.transition = 'none';
  glider.hidden = false; glider.style.transform = `translateY(${a.offsetTop}px)`; glider.style.height = `${a.offsetHeight}px`;
  if (first) { glider.getBoundingClientRect(); glider.style.transition = ''; }
}
addEventListener('resize', glide);
function badge(link, n) {
  let b = link.querySelector('.count'); if (n && !b) { b = document.createElement('b'); b.className = 'count'; link.append(b); }
  if (b) { if (n) { b.textContent = n; b.setAttribute('aria-label', `, ${n} waiting for your approval`); } else b.remove(); }
}
function header(error) {
  const me = store.adapter && store.get('members', access.memberId);
  badge(todayLink, T.toDecide().length); badge(docsLink, L.docsToDecide()); updateBell();
  document.title = `${unread() ? `(${unread()}) ` : ''}${VIEWS[current()][0]} | ${store.project.name}`;
  create.hidden = !store.adapter || !canCreate(); seek.hidden = !store.adapter;
  conn.className = error ? 'bad' : store.adapter?.kind ?? '';
  mark(conn, current() === 'data');
  document.getElementById('conn-text').textContent = error ? 'Disconnected' : store.adapter?.kind === 'demo' ? 'Sample data' : team ? (D.waiting() ? `${D.waiting()} to approve` : me ? called(me) : access.email) : store.problems.length ? 'Files need checking' : 'Connected';
  conn.title = error ? message(error) : store.adapter?.label ?? '';
}
async function connect(adapter, after) {
  D.ui.note = '';
  try { await store.use(adapter, () => setMe(readMe())); await after?.(); toast('Connected'); makeRepeats(); } catch (e) { if (e.name !== 'AbortError') D.ui.note = message(e); }
  render();
}
const readMe = () => { try { return localStorage.getItem(`pm-me-${store.adapter.kind}`) ?? ''; } catch { return ''; } };
function setMe(id) { store.me = store.get('members', id) ? id : ''; try { localStorage.setItem(`pm-me-${store.adapter.kind}`, store.me); } catch { /* bỏ qua */ } T.goHome(); }
async function openFolder(handle) {
  if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') { D.ui.note = 'You have not allowed the app to write to the folder.'; render(); return; }
  await connect(new FolderAdapter(handle), async () => { D.ui.waiting = null; await rememberFolder(handle).catch(() => {}); });
}

const goDay = (day) => { T.ui.day = day; render(); };
// Sang tab Today | Schedule từ nơi khác. slot: mở một khối giờ đã có; task: xếp giờ cho một công việc; day và who: xem lịch của người đó trong ngày đó.
T.planner.open = ({ slot, task, day, who }) => {
  const b = slot && planNow().list.find((x) => x.id === slot), one = b?.who ?? who ?? store.get('tasks', task)?.memberId; closeFloat();
  T.ui.day = b?.day ?? day ?? (current() === 'today' ? T.ui.day : today()); if (one && T.ui.member && T.ui.member !== one) T.ui.member = one;
  S.needPlan(); if (current() !== 'today') location.hash = '#today'; render(); if (b) S.showSlot(b.id); else if (task) S.planTask(task, '');
};
// Mở danh sách việc nhỏ của một công việc: phần vừa mở trượt xuống, không chạy lại ở những lần vẽ sau.
function unfold(id) {
  const on = showSubs(id); render(); if (!on || calm()) return;
  const b = document.getElementById(`sb-${id}`), rows = []; if (b?.matches('.subbar')) rows.push(b.nextElementSibling); else for (let r = b?.closest('.grow')?.nextElementSibling; r?.matches('.gsub'); r = r.nextElementSibling) rows.push(r);
  for (const r of rows) r?.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
}
const actions = {
  accept: (d, b) => { b.disabled = true; return T.decide(d, true); }, decline: (d, b) => { b.disabled = true; return T.decide(d, false); }, withdraw: (d, b) => { b.disabled = true; return T.withdraw(d); },
  level: (d) => D.setLevel(d.id, d.n), task: (d) => T.editTask(d.id), update: (d) => T.dailyUpdate(d.id),
  day: (d) => goDay(addDays(T.ui.day, Number(d.n))), goday: (d) => goDay(d.n), now: () => (current() === 'gantt' ? T.scrollToToday(view, calm() ? 'instant' : 'smooth') : goDay(today())),
  pickday: (_, b) => { setBusy(true); pickDay(b, T.ui.day, (day) => { T.ui.day = day; pending = true; }, () => setBusy(false)); },
  pane: (d) => { S.setPane(d.n); shown = null; render(); document.getElementById(`pane-${d.n}`)?.focus({ preventScroll: true }); }, 'plan-edit': (d, b) => S.editSlot(d.id, b), 'plan-task': (d, b) => S.planTask(d.id, d.n, b), 'plan-new': (d) => S.newSlot(d.id), 'plan-copy': (d) => S.copyPlan(d.id), 'plan-day': (d) => T.planner.open({ day: d.n, who: d.id }),
  'ends-more': () => { S.moreEnds(); render(); },
  search: openSearch, add: (_, b) => openAdd(b), subs: (d) => unfold(d.id),
  doc: (d) => L.pickDoc(d.id), 'doc-go': (d) => L.goDoc(d.id), 'doc-fold': (d) => L.foldDoc(d.id), 'doc-all': (d) => L.foldAll(!!d.n), 'doc-zoom': (d) => L.zoomDoc(Number(d.n)), 'doc-edit': (d) => L.editDoc(d.id), 'doc-close': () => L.closeDoc(),
  'doc-decide': (d, b) => { b.parentElement.querySelectorAll('button').forEach((x) => { x.disabled = true; }); return L.decideDocs(d.items, !!d.n); },
  who: (d) => { T.ui.member = d.id; render(); }, focus: (d) => { T.ui.member = T.ui.member === d.id ? '' : d.id; render(); }, mark: (d) => toggleMark(d.id, d.n), everyone: () => { T.ui.everyone = !T.ui.everyone; render(); },
  tag: (d) => searchTag(d.n), tags: () => { T.ui.tags = !T.ui.tags; render(); }, times: () => { T.ui.times = !T.ui.times; render(); }, 'rep-week': (d) => { moveWeek(Number(d.n)); render(); }, 'by-tag': (d) => { T.ui.tag = tagKey(T.ui.tag) === tagKey(d.n) ? '' : d.n; render(); },
  holiday: (d) => D.editHoliday(d.id), 'holidays-vn': (d) => D.addVietnam(d.n), zoom: (d) => { T.ui.zoom = d.n; shown = null; render(); document.getElementById(`opt-z-${d.n}`)?.focus({ preventScroll: true }); },
  account: (d) => D.editAccount(d.id), approve: (d) => D.approve(d.id), 'send-code': (d) => D.sendCode(d.id), password: () => D.changePassword(), signout: async () => { await auth.signOut(); location.reload(); },
  'pick-tag': (d) => D.pickTag(d.n), 'tag-same': (d) => D.pickTags(JSON.parse(d.n)), 'tag-clear': () => D.pickTags([]), 'merge-tags': () => D.editTags(),
  member: (d) => D.editMember(d.id), profile: () => D.editMember(store.me, true), project: () => D.editProject(),
  pick: async () => { let h; try { h = await pickFolder(); } catch (e) { if (e.name !== 'AbortError') { D.ui.note = message(e); render(); } return; } await openFolder(h); },
  reconnect: () => openFolder(D.ui.waiting),
  graph: async () => { const p = parseShareLink(D.ui.link); if (!p.ok) return; let a; try { a = await GraphAdapter.open(await signIn(cfg), p.url); } catch (e) { D.ui.note = message(e); render(); return; } await connect(a); },
  disconnect: async () => { await forgetFolder().catch(() => {}); D.ui.waiting = null; await connect(new DemoAdapter()); },
  'demo-reset': async () => { store.adapter.reset(); await store.refresh(); toast('Sample data reset'); },
  export: async () => {
    const text = JSON.stringify(store.export(), null, 1);
    if (window.self !== window.top) { try { await navigator.clipboard.writeText(text); toast('Downloads are not available in this preview, so the data was copied instead'); } catch { toast('Downloads are not available in this preview'); } return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = `backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};
const changes = {
  tick: (_, d, el) => tick(d.id, d.n, el.checked),
  // Đợi nút gạt trượt xong rồi mới đổi màn hình. Report và Library vẽ lại từ đầu, các tab khác trượt từng thẻ về chỗ mới.
  brief: (_, __, el) => { T.setBrief(el.checked); setTimeout(() => { if (['report', 'library', 'gantt'].includes(current())) shown = null; render(); document.getElementById('brief')?.focus({ preventScroll: true }); }, calm() ? 0 : 200); },
  'auto-approve': (_, __, el) => D.setAutoApprove(el.checked), status: (v, d) => T.setStatus(d.id, v), me: (v) => { setMe(v); render(); },
  'mine-first': (_, __, el) => { T.setMineFirst(el.checked); toast(el.checked ? 'Every tab now opens with your tasks' : 'Every tab now opens with Everyone'); },
  hours: (_, d, el) => setTimeout(() => D.setHours(Number(d.n), d.id, el), d.id === 'on' && !calm() ? 200 : 0),
  link: (v) => { const p = parseShareLink(v); D.ui.link = p.ok ? p.url : v.trim(); D.saveLink(p.ok ? p.url : ''); render(); },
};
for (const root of [view, side]) root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) actions[b.dataset.act]?.(b.dataset, b); });
view.addEventListener('change', (e) => { const k = e.target.dataset?.change; if (k) changes[k]?.(e.target.value, e.target.dataset, e.target); });
// Bấm menu Today thì luôn về ngày hôm nay. Đổi cỡ màn hình thì đặt lại chỗ của các lựa chọn.
todayLink.addEventListener('click', () => { T.ui.day = today(); if (current() === 'today') render(); });
for (const q of [wide, full, S.roomy]) q.addEventListener('change', render);
addEventListener('hashchange', () => { if (current() !== shown) render(); if (team && store.adapter && current() === 'data') D.loadAccounts().then(render, () => {}); });
store.addEventListener('change', render); store.addEventListener('sync', () => header());

// Tự tải thay đổi của người khác khi app đang mở.
let opened = today();
// Việc lặp lại đã tới ngày thì tạo việc mới. Máy nào mở app trước thì máy đó làm, mã việc tính từ ngày nên không bị trùng.
const tried = new Map(); let making = false;
async function makeRepeats() {
  if (making || busy || !store.adapter || !hasRepeat()) return;
  const day = today(), off = holidays(), list = [];
  for (const { head } of chains(store.all('tasks')).values()) { const turn = head && dueTurn(head, day, off), k = turn && `${head.id} ${turn.day}`; if (turn && !(Date.now() - tried.get(k) < 3e5)) { tried.set(k, Date.now()); list.push({ id: head.id, turn }); } }
  if (!list.length) return;
  making = true; try { await store.repeat(list, day); } catch (e) { header(e); } finally { making = false; }
}
async function sync() {
  // App mở qua đêm: đang xem hôm nay thì sang ngày mới vẫn là hôm nay.
  if (today() !== opened) { if (T.ui.day === opened) T.ui.day = today(); opened = today(); render(); dayCheck(); }
  if (store.adapter?.kind === 'demo') makeRepeats();
  if (store.adapter && current() === 'today' && S.moveNow()) render(); // một khối giờ vừa bắt đầu hoặc vừa hết
  // Tab đang ẩn thì nghỉ. Riêng khi bật thông báo nổi thì vẫn hỏi mỗi phút một lần.
  if (busy || !store.adapter || store.adapter.kind === 'demo' || (document.hidden && !(popups() && Date.now() - store.lastSync > 55e3))) return;
  try { if (team) await checkAccount(); await store.refresh(); await makeRepeats(); } catch (e) { header(e); }
}
// Mỗi ngày một lần, app của Supervisor và Admin nhờ máy chủ tìm việc vừa quá hạn để báo.
const dayCheck = () => { if (team && isManager() && hasNew()) store.dailyCheck(today()).catch(() => {}); };
// Admin có thể đổi quyền hoặc khóa tài khoản khi app đang mở, nên cứ 5 phút hỏi lại một lần.
let checked = Date.now();
async function checkAccount() {
  if (Date.now() - checked < 3e5) return;
  const { account } = await auth.whoAmI(); checked = Date.now();
  if (!account) location.reload();
  else { Object.assign(access, account); await D.loadAccounts(); render(); }
}
async function startTeam() {
  let client, error = auth.checkConfig(cfg.supabase);
  try { if (!error) client = await auth.openClient(cfg.supabase); } catch (e) { error = message(e); }
  const box = document.createElement('div'); view.replaceChildren(box);
  for (;;) {
    Object.assign(access, await gate(box, { error }));
    try { await store.use(new SupabaseAdapter(client), () => { store.me = access.memberId; T.goHome(); }); await D.loadAccounts(); break; } catch (e) { box.innerHTML = '<div class="gate"><div class="panel"><h2>Could not load the data</h2><p class="err" role="alert"></p><button class="primary">Try again</button></div></div>'; box.querySelector('.err').textContent = message(e); await new Promise((ok) => { box.querySelector('button').onclick = ok; }); }
  }
  auth.onSignedOut(() => location.reload());
  document.body.classList.remove('locked'); dayCheck();
}
setInterval(sync, 20000); document.addEventListener('visibilitychange', sync);

if (team) await startTeam();
else await store.use(new DemoAdapter(), () => setMe(readMe()));
if (!team && folderSupported()) {
  const h = await recallFolder().catch(() => null);
  if (h) {
    if ((await h.queryPermission({ mode: 'readwrite' }).catch(() => '')) === 'granted') await connect(new FolderAdapter(h));
    else { D.ui.waiting = h; const b = document.getElementById('banner'); b.hidden = false; b.innerHTML = '<span>The app is showing sample data. Reopen your data folder.</span><button>Reopen folder</button>'; b.querySelector('button').onclick = async () => { await openFolder(h); if (store.adapter.kind === 'folder') b.hidden = true; }; }
  }
}
render(); makeRepeats();
dlg.addEventListener('click', (e) => { if (e.target === dlg && !dlg.querySelector('textarea,input:not([type=range]):not([type=checkbox])')) dlg.close(); });
