import cfg from '../config.js';
import { addDays, today } from './util.js';
import { store } from './store.js';
import { parseShareLink } from './link.js';
import { DemoAdapter } from './adapters/demo.js';
import { FolderAdapter, folderSupported, pickFolder, rememberFolder, recallFolder, forgetFolder } from './adapters/folder.js';
import { GraphAdapter, signIn } from './adapters/graph.js';
import { SupabaseAdapter } from './adapters/supabase.js';
import { toast, message, quick } from './ui.js';
import { access, canCreate } from './access.js';
import * as auth from './auth.js';
import { gate } from './views/login.js';
import { icon } from './icons.js';
import * as T from './views/tasks.js';
import { matrixView, bindMatrix, toggleMark } from './views/matrix.js';
import { reportView, bindReport, rememberReport } from './views/report.js';
import * as D from './views/data.js';
import { pickDay } from './pickers.js';
import { remember } from './views/drag.js';

// Có cấu hình Supabase thì bắt buộc đăng nhập. Bản offline mở từ ổ đĩa không có mạng nên không dùng.
const team = !!cfg.supabase?.url && location.protocol !== 'file:';
document.body.classList.toggle('locked', team);
const view = document.getElementById('view'), side = document.getElementById('opts'), wide = matchMedia('(min-width:1241px)'), full = matchMedia('(min-width:1680px)'), calm = matchMedia('(prefers-reduced-motion:reduce)');
const nav = document.getElementById('nav'), conn = document.getElementById('conn'), dlg = document.getElementById('dlg');
const VIEWS = { today: ['Today', T.todayView], kanban: ['Kanban', T.kanbanView, T.bindKanban], gantt: ['Gantt', T.ganttView, T.bindGantt], matrix: ['Eisenhower', matrixView, bindMatrix], report: ['Report', reportView, bindReport], data: team ? ['Settings', D.teamView] : ['Data', () => D.dataView(cfg)] };
const NAV_TONE = { today: 'butter', kanban: 'blue', gantt: 'lilac', matrix: 'rose', report: 'mint' };
nav.innerHTML = Object.entries(NAV_TONE).map(([k, tone]) => `<a href="#${k}"><span class="tile t-${tone}">${icon(k)}</span>${VIEWS[k][0]}</a>`).join('') + '<i class="glider" hidden></i>';
const glider = nav.querySelector('.glider'), todayLink = nav.querySelector('a'), create = document.getElementById('new');
create.querySelector('span').innerHTML = icon('plus'); create.onclick = () => T.newTask();
conn.querySelector('.tile').innerHTML = icon(team ? 'users' : 'data'); conn.querySelector('b').textContent = VIEWS.data[0];
const mark = (a, on) => { if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); };
let busy = false, pending = false, shown = null;
const setBusy = (v) => { busy = v; if (!v && pending) setTimeout(render); };
const current = () => { const k = location.hash.slice(1); return VIEWS[k] ? k : 'today'; };

function render() {
  if (!store.adapter) return; // còn ở cổng đăng nhập
  if (busy) { pending = true; return; }
  pending = false;
  const key = current(), [, draw, bind] = VIEWS[key], same = key === shown;
  const at = document.activeElement, focus = same && (view.contains(at) || side.contains(at)) ? at.id : '', down = side.scrollTop;
  const settle = !same ? null : key === 'report' ? rememberReport(view) : ['kanban', 'today', 'matrix'].includes(key) ? remember(view, key === 'matrix') : null;
  const inner = ['#gantt', '.board', '.scroll', ...[...view.querySelectorAll('[data-keep]')].map((e) => `[data-keep=${e.dataset.keep}]`)].map((s) => [s, same ? view.querySelector(s) : null]).map(([s, el]) => [s, el?.scrollLeft, el?.scrollTop]);
  // Mỗi lần vẽ dùng một khung mới để các sự kiện cũ không cộng dồn.
  const box = document.createElement('div'); box.className = `v-${key}`; box.innerHTML = draw();
  // Đổi tab: màn hình mới trượt nhẹ vào theo đúng chiều của menu.
  if (shown && !same) { const order = Object.keys(VIEWS); box.classList.add('enter'); box.style.setProperty('--from', order.indexOf(key) > order.indexOf(shown) ? '28px' : '-28px'); }
  if (!same) box.classList.add('play'); // vừa mở: biểu đồ và ma trận vẽ từ đầu
  view.replaceChildren(box);
  // Màn hình lớn: mọi lựa chọn nằm gọn trong thanh bên trái.
  const opts = wide.matches ? box.querySelector('.options') : null; side.replaceChildren(...(opts ? [opts] : [])); if (same) side.scrollTop = down;
  bind?.(box, setBusy);
  if (same) { for (const [s, x, y] of inner) { const el = box.querySelector(s); if (el && x !== undefined) { el.scrollLeft = x; el.scrollTop = y; } } if (focus) document.getElementById(focus)?.focus({ preventScroll: true }); } else { if (key === 'gantt') T.scrollToToday(box); if (shown) scrollTo(0, 0); }
  settle?.(box);
  shown = key;
  for (const a of nav.querySelectorAll('a')) mark(a, a.hash === `#${key}`);
  glide();
  document.getElementById('project').textContent = store.project.name; document.title = `${VIEWS[key][0]} | ${store.project.name}`;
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
function header(error) {
  const n = T.toDecide().length; let badge = todayLink.querySelector('.count');
  if (n && !badge) { badge = document.createElement('b'); badge.className = 'count'; todayLink.append(badge); }
  if (badge) { if (n) { badge.textContent = n; badge.setAttribute('aria-label', `, ${n} waiting for your approval`); } else badge.remove(); }
  create.hidden = !store.adapter || !canCreate();
  conn.className = error ? 'bad' : store.adapter?.kind ?? '';
  mark(conn, current() === 'data');
  document.getElementById('conn-text').textContent = error ? 'Disconnected' : store.adapter?.kind === 'demo' ? 'Sample data' : team ? (D.waiting() ? `${D.waiting()} to approve` : store.get('members', access.memberId)?.name ?? access.email) : store.problems.length ? 'Files need checking' : 'Connected';
  conn.title = error ? message(error) : store.adapter?.label ?? '';
}
async function connect(adapter, after) {
  D.ui.note = '';
  try { await store.use(adapter); setMe(readMe()); await after?.(); toast('Connected'); } catch (e) { if (e.name !== 'AbortError') D.ui.note = message(e); }
  render();
}
const readMe = () => { try { return localStorage.getItem(`pm-me-${store.adapter.kind}`) ?? ''; } catch { return ''; } };
function setMe(id) { store.me = store.get('members', id) ? id : ''; try { localStorage.setItem(`pm-me-${store.adapter.kind}`, store.me); } catch { /* bỏ qua */ } }
async function openFolder(handle) {
  if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') { D.ui.note = 'You have not allowed the app to write to the folder.'; render(); return; }
  await connect(new FolderAdapter(handle), async () => { D.ui.waiting = null; await rememberFolder(handle).catch(() => {}); });
}

const goDay = (day) => { T.ui.day = day; render(); };
const actions = {
  accept: (d, b) => { b.disabled = true; return T.decide(d, true); }, decline: (d, b) => { b.disabled = true; return T.decide(d, false); }, withdraw: (d, b) => { b.disabled = true; return T.withdraw(d); },
  level: (d) => D.setLevel(d.id, d.n), task: (d) => T.editTask(d.id), update: (d) => T.dailyUpdate(d.id),
  day: (d) => goDay(addDays(T.ui.day, Number(d.n))), goday: (d) => goDay(d.n), now: () => (current() === 'gantt' ? T.scrollToToday(view, calm.matches ? 'instant' : 'smooth') : goDay(today())),
  pickday: (_, b) => { setBusy(true); pickDay(b, T.ui.day, (day) => { T.ui.day = day; pending = true; }, () => setBusy(false)); },
  who: (d) => { T.ui.member = d.id; render(); }, focus: (d) => { T.ui.member = T.ui.member === d.id ? '' : d.id; render(); }, mark: (d) => toggleMark(d.id, d.n), everyone: () => { T.ui.everyone = !T.ui.everyone; render(); },
  holiday: (d) => D.editHoliday(d.id), 'holidays-vn': (d) => D.addVietnam(d.n), zoom: (d) => { T.ui.zoom = d.n; shown = null; render(); document.getElementById(`opt-z-${d.n}`)?.focus({ preventScroll: true }); },
  account: (d) => D.editAccount(d.id), approve: (d) => D.approve(d.id), 'send-code': (d) => D.sendCode(d.id), password: () => D.changePassword(), signout: async () => { await auth.signOut(); location.reload(); },
  member: (d) => D.editMember(d.id), project: () => D.editProject(),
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
  'auto-approve': (_, __, el) => D.setAutoApprove(el.checked), status: (v, d) => T.setStatus(d.id, v), me: (v) => { setMe(v); render(); },
  link: (v) => { const p = parseShareLink(v); D.ui.link = p.ok ? p.url : v.trim(); D.saveLink(p.ok ? p.url : ''); render(); },
};
for (const root of [view, side]) root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) actions[b.dataset.act]?.(b.dataset, b); });
view.addEventListener('change', (e) => { const k = e.target.dataset?.change; if (k) changes[k]?.(e.target.value, e.target.dataset, e.target); });
// Bấm menu Today thì luôn về ngày hôm nay. Đổi cỡ màn hình thì đặt lại chỗ của các lựa chọn.
todayLink.addEventListener('click', () => { T.ui.day = today(); if (current() === 'today') render(); });
for (const q of [wide, full]) q.addEventListener('change', render);
addEventListener('hashchange', () => { render(); if (team && store.adapter && current() === 'data') D.loadAccounts().then(render, () => {}); });
store.addEventListener('change', render); store.addEventListener('sync', () => header());

// Tự tải thay đổi của người khác khi app đang mở.
let opened = today();
async function sync() {
  // App mở qua đêm: đang xem hôm nay thì sang ngày mới vẫn là hôm nay.
  if (today() !== opened) { if (T.ui.day === opened) T.ui.day = today(); opened = today(); render(); }
  if (document.hidden || busy || store.adapter?.kind === 'demo') return;
  try { if (team) await checkAccount(); await store.refresh(); } catch (e) { header(e); }
}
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
    try { await store.use(new SupabaseAdapter(client)); await D.loadAccounts(); break; } catch (e) { box.innerHTML = '<div class="gate"><div class="panel"><h2>Could not load the data</h2><p class="err" role="alert"></p><button class="primary">Try again</button></div></div>'; box.querySelector('.err').textContent = message(e); await new Promise((ok) => { box.querySelector('button').onclick = ok; }); }
  }
  store.me = access.memberId;
  auth.onSignedOut(() => location.reload());
  document.body.classList.remove('locked');
}
setInterval(sync, 20000); document.addEventListener('visibilitychange', sync);

if (team) await startTeam();
else { await store.use(new DemoAdapter()); setMe(readMe()); }
if (!team && folderSupported()) {
  const h = await recallFolder().catch(() => null);
  if (h) {
    if ((await h.queryPermission({ mode: 'readwrite' }).catch(() => '')) === 'granted') await connect(new FolderAdapter(h));
    else { D.ui.waiting = h; const b = document.getElementById('banner'); b.hidden = false; b.innerHTML = '<span>The app is showing sample data. Reopen your data folder.</span><button>Reopen folder</button>'; b.querySelector('button').onclick = async () => { await openFolder(h); if (store.adapter.kind === 'folder') b.hidden = true; }; }
  }
}
render();
dlg.addEventListener('click', (e) => { if (e.target === dlg && !dlg.querySelector('textarea,input:not([type=range]):not([type=checkbox])')) dlg.close(); });
