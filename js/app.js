import cfg from '../config.js';
import { addDays, isDate, today } from './util.js';
import { store } from './store.js';
import { parseShareLink } from './link.js';
import { DemoAdapter } from './adapters/demo.js';
import { FolderAdapter, folderSupported, pickFolder, rememberFolder, recallFolder, forgetFolder } from './adapters/folder.js';
import { GraphAdapter, signIn } from './adapters/graph.js';
import { toast, message, quick } from './ui.js';
import * as T from './views/tasks.js';
import * as F from './views/factory.js';
import * as D from './views/data.js';

const view = document.getElementById('view'), nav = document.getElementById('nav'), conn = document.getElementById('conn'), dlg = document.getElementById('dlg');
const VIEWS = { homnay: ['Hôm nay', T.todayView], kanban: ['Kanban', T.kanbanView, T.bindKanban], gantt: ['Gantt', T.ganttView, T.bindGantt], layout: ['Layout', F.layoutView, F.bindLayout], sanxuat: ['Sản xuất', F.productionView, F.drawCharts], dulieu: ['Dữ liệu', () => D.dataView(cfg)] };
let busy = false, pending = false, shown = null;
const setBusy = (v) => { busy = v; if (!v && pending) setTimeout(render); };
const current = () => { const k = location.hash.slice(1); return VIEWS[k] ? k : 'homnay'; };

function render() {
  if (busy) { pending = true; return; }
  pending = false;
  const key = current(), [, draw, bind] = VIEWS[key], same = key === shown;
  const focus = same && view.contains(document.activeElement) ? document.activeElement.id : '';
  const inner = ['#gantt', '.board', '.floorwrap', '.scroll'].map((s) => [s, same ? view.querySelector(s) : null]).map(([s, el]) => [s, el?.scrollLeft, el?.scrollTop]);
  // Mỗi lần vẽ dùng một khung mới để các sự kiện cũ không cộng dồn.
  const box = document.createElement('div'); box.className = `v-${key}`; box.innerHTML = draw(); view.replaceChildren(box);
  bind?.(box, setBusy);
  if (same) { for (const [s, x, y] of inner) { const el = box.querySelector(s); if (el && x !== undefined) { el.scrollLeft = x; el.scrollTop = y; } } if (focus) document.getElementById(focus)?.focus({ preventScroll: true }); } else { if (key === 'gantt') T.scrollToToday(box); if (shown) scrollTo(0, 0); }
  shown = key;
  nav.innerHTML = Object.entries(VIEWS).filter(([k]) => k !== 'dulieu').map(([k, [l]]) => `<a href="#${k}"${k === key ? ' aria-current="page"' : ''}>${l}</a>`).join('');
  document.getElementById('project').textContent = store.project.name; document.title = `${VIEWS[key][0]} | ${store.project.name}`;
  header();
}
function header(error) {
  conn.className = error ? 'bad' : store.adapter?.kind ?? '';
  conn.toggleAttribute('aria-current', current() === 'dulieu');
  conn.querySelector('span').textContent = error ? 'Mất kết nối' : store.adapter?.kind === 'demo' ? 'Dữ liệu mẫu' : store.problems.length ? 'Cần kiểm tra file' : 'Đã kết nối';
  conn.title = error ? message(error) : store.adapter?.label ?? '';
}
async function connect(adapter, after) {
  D.ui.note = '';
  try { await store.use(adapter); setMe(readMe()); await after?.(); toast('Đã kết nối'); } catch (e) { if (e.name !== 'AbortError') D.ui.note = message(e); }
  render();
}
const readMe = () => { try { return localStorage.getItem(`pm-me-${store.adapter.kind}`) ?? ''; } catch { return ''; } };
function setMe(id) { store.me = store.get('members', id) ? id : ''; try { localStorage.setItem(`pm-me-${store.adapter.kind}`, store.me); } catch { /* bỏ qua */ } }
async function openFolder(handle) {
  if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') { D.ui.note = 'Bạn chưa cho phép app ghi vào thư mục.'; render(); return; }
  await connect(new FolderAdapter(handle), async () => { D.ui.waiting = null; await rememberFolder(handle).catch(() => {}); });
}

const actions = {
  'task-new': () => T.editTask(), task: (d) => T.editTask(d.id), update: (d) => T.dailyUpdate(d.id),
  day: (d) => { T.ui.day = addDays(T.ui.day, Number(d.n)); render(); }, zoom: (d) => { T.ui.zoom = d.n; shown = null; render(); },
  fday: (d) => { F.ui.day = addDays(F.ui.day, Number(d.n)); render(); },
  'layout-edit': () => { F.ui.edit = !F.ui.edit; render(); }, 'eq-new': () => F.editEquipment(), 'eq-edit': (d) => F.editEquipment(d.id), 'eq-status': (d) => F.editStatus(d.id),
  'img-del': () => quick(() => store.save('settings', { id: 'layout', image: '' }), 'Đã bỏ ảnh'), daily: (d) => F.editDaily(d.id, d.day),
  member: (d) => D.editMember(d.id), lineitem: (d) => D.editLine(d.id), project: () => D.editProject(),
  pick: async () => { let h; try { h = await pickFolder(); } catch (e) { if (e.name !== 'AbortError') { D.ui.note = message(e); render(); } return; } await openFolder(h); },
  reconnect: () => openFolder(D.ui.waiting),
  graph: async () => { const p = parseShareLink(D.ui.link); if (!p.ok) return; let a; try { a = await GraphAdapter.open(await signIn(cfg), p.url); } catch (e) { D.ui.note = message(e); render(); return; } await connect(a); },
  disconnect: async () => { await forgetFolder().catch(() => {}); D.ui.waiting = null; await connect(new DemoAdapter()); },
  'demo-reset': async () => { store.adapter.reset(); await store.refresh(); toast('Đã đặt lại dữ liệu mẫu'); },
  export: async () => {
    const text = JSON.stringify(store.export(), null, 1);
    if (window.self !== window.top) { try { await navigator.clipboard.writeText(text); toast('Bản xem thử không tải file được, đã sao chép dữ liệu'); } catch { toast('Bản xem thử không tải file được'); } return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = `sao-luu-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
};
const changes = {
  member: (v) => { T.ui.member = v; render(); }, day: (v) => { if (isDate(v)) T.ui.day = v; render(); }, fday: (v) => { if (isDate(v)) F.ui.day = v; render(); }, line: (v) => { F.ui.line = v; render(); },
  status: (v, d) => T.setStatus(d.id, v), me: (v) => { setMe(v); render(); }, 'layout-img': (_, __, el) => F.setLayoutImage(el.files[0]),
  link: (v) => { const p = parseShareLink(v); D.ui.link = p.ok ? p.url : v.trim(); D.saveLink(p.ok ? p.url : ''); render(); },
};
view.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) actions[b.dataset.act]?.(b.dataset); });
view.addEventListener('change', (e) => { const k = e.target.dataset?.change; if (k) changes[k]?.(e.target.value, e.target.dataset, e.target); });
addEventListener('hashchange', render);
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (current() === 'sanxuat') F.drawCharts(view); }, 150); });
store.addEventListener('change', render); store.addEventListener('sync', () => header());

// Tự tải thay đổi của người khác khi app đang mở.
async function sync() {
  if (document.hidden || busy || store.adapter?.kind === 'demo') return;
  try { await store.refresh(); } catch (e) { header(e); }
}
setInterval(sync, 20000); document.addEventListener('visibilitychange', sync);

await store.use(new DemoAdapter());
setMe(readMe());
if (folderSupported()) {
  const h = await recallFolder().catch(() => null);
  if (h) {
    if ((await h.queryPermission({ mode: 'readwrite' }).catch(() => '')) === 'granted') await connect(new FolderAdapter(h));
    else { D.ui.waiting = h; const b = document.getElementById('banner'); b.hidden = false; b.innerHTML = '<span>App đang hiện dữ liệu mẫu. Hãy mở lại thư mục dữ liệu của bạn.</span><button>Mở lại thư mục</button>'; b.querySelector('button').onclick = async () => { await openFolder(h); if (store.adapter.kind === 'folder') b.hidden = true; }; }
  }
}
render();
dlg.addEventListener('click', (e) => { if (e.target === dlg && !dlg.querySelector('textarea,input:not([type=range]):not([type=checkbox])')) dlg.close(); });
