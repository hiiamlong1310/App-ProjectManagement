import { esc, today, addDays, diffDays, dm, dmy, weekday, parse, monday, newId, num, clamp } from '../util.js';
import { store } from '../store.js';
import { STATUSES, PRIORITIES, nameOf, isLate, applyProgress, applyStatus } from '../model.js';
import { form, people, options, quick, tagFor } from '../ui.js';

const who = (id) => store.get('members', id)?.name ?? 'Chưa giao';
export const ui = { member: '', zoom: 'day', day: today(), start: null };
const byEnd = (a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0);
const chosen = () => store.all('tasks').filter((t) => !ui.member || t.memberId === ui.member);
export const memberFilter = () => `<label class="inline">Người phụ trách <select id="flt-member" data-change="member">${options(people('Tất cả'), ui.member)}</select></label>`;

export function editTask(id) {
  const t = store.get('tasks', id) ?? { id: newId('t'), title: '', memberId: ui.member || store.me, start: today(), end: addDays(today(), 3), status: 'todo', progress: 0, priority: 'normal', note: '' };
  const tag = tagFor('tasks', t.id), isNew = !store.get('tasks', id);
  form({
    title: isNew ? 'Thêm công việc' : 'Sửa công việc',
    fields: [
      { name: 'title', label: 'Tên công việc', value: t.title, required: true },
      { name: 'memberId', label: 'Người phụ trách', type: 'select', options: people(), value: t.memberId, half: true },
      { name: 'priority', label: 'Ưu tiên', type: 'select', options: PRIORITIES, value: t.priority, half: true },
      { name: 'start', label: 'Bắt đầu', type: 'date', value: t.start, required: true, half: true },
      { name: 'end', label: 'Hạn xong', type: 'date', value: t.end, required: true, half: true },
      { name: 'progress', label: 'Tiến độ', type: 'range', value: t.progress },
      { name: 'blocked', label: 'Đang vướng, cần hỗ trợ', type: 'check', value: t.status === 'blocked' },
      { name: 'note', label: 'Ghi chú', type: 'area', value: t.note },
    ],
    check: (v) => (v.end < v.start ? 'Hạn xong phải sau ngày bắt đầu.' : ''),
    onSave: ({ progress, blocked, ...v }, force) => store.save('tasks', applyProgress({ ...t, ...v, status: num(progress) === 0 && num(t.progress) === 0 && t.status === 'todo' ? 'todo' : t.status === 'blocked' ? 'doing' : t.status }, progress, blocked), tag(force)),
    onDelete: isNew ? null : () => store.remove('tasks', t.id, tag()),
  });
}

export function dailyUpdate(taskId) {
  const t = store.get('tasks', taskId); if (!t) return;
  const day = ui.day, id = `${day}_${t.memberId || 'none'}_${t.id}`, u = store.get('updates', id);
  const tagU = tagFor('updates', id), tagT = tagFor('tasks', t.id);
  form({
    title: `Cập nhật ngày ${dm(day)}`,
    fields: [
      { type: 'html', html: `<p class="lead">${esc(t.title)}</p>` },
      { name: 'progress', label: 'Tiến độ', type: 'range', value: u?.progress ?? t.progress },
      { name: 'done', label: 'Hôm nay đã làm gì', type: 'area', value: u?.done, required: true },
      { name: 'issue', label: 'Vướng mắc (để trống nếu không có)', type: 'area', value: u?.issue, rows: 2 },
    ],
    onSave: async (v, force) => {
      const next = { id, date: day, taskId: t.id, memberId: t.memberId, done: v.done, issue: v.issue, progress: num(v.progress) };
      // Ghi bù cho ngày cũ thì không kéo lùi tiến độ hiện tại của công việc.
      const newer = store.all('updates').some((x) => x.taskId === t.id && x.date > day);
      if (!newer) await store.save('tasks', applyProgress({ ...t, status: t.status === 'blocked' ? 'doing' : t.status }, v.progress, !!v.issue), tagT(force));
      await store.save('updates', next, tagU(force));
    },
  });
}

export function todayView() {
  const day = ui.day, ups = store.all('updates').filter((u) => u.date === day);
  const open = store.all('tasks').filter((t) => (t.start <= day && t.status !== 'done') || ups.some((u) => u.taskId === t.id));
  const groups = [...store.all('members').sort((a, b) => (a.id === store.me ? -1 : b.id === store.me ? 1 : a.name.localeCompare(b.name, 'vi'))), { id: '', name: 'Chưa giao', role: '' }]
    .map((m) => ({ m, list: open.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === m.id).sort(byEnd) })).filter((g) => (g.list.length || g.m.id) && (!ui.member || g.m.id === ui.member));
  const withWork = groups.filter((g) => g.m.id && g.list.length), sent = withWork.filter((g) => ups.some((u) => u.memberId === g.m.id));
  const late = open.filter((t) => isLate(t, day)).length, stuck = open.filter((t) => t.status === 'blocked').length;
  return `<div class="bar"><h2>Tiến độ ngày ${dmy(day)}</h2><div class="stepper"><button data-act="day" data-n="-1" aria-label="Ngày trước">‹</button><input type="date" id="day" data-change="day" value="${day}" aria-label="Chọn ngày"><button data-act="day" data-n="1" aria-label="Ngày sau">›</button></div>${memberFilter()}<button class="primary" data-act="task-new">Thêm công việc</button></div>
  <dl class="figures"><div><dt>Người đã cập nhật</dt><dd>${sent.length}/${withWork.length}</dd></div><div><dt>Việc đang mở</dt><dd>${open.filter((t) => t.status !== 'done').length}</dd></div><div class="${late ? 'hot' : ''}"><dt>Quá hạn</dt><dd>${late}</dd></div><div class="${stuck ? 'hot' : ''}"><dt>Đang vướng</dt><dd>${stuck}</dd></div></dl>
  ${groups.map(({ m, list }) => `<section class="person"><h3>${esc(m.name)}<small>${esc(m.role)}</small></h3>${list.length ? `<ul class="rows">${list.map((t) => {
    const u = ups.find((x) => x.taskId === t.id);
    return `<li><div class="what"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button><small class="${isLate(t, day) ? 'late' : ''}">${isLate(t, day) ? 'Quá hạn ' : 'Hạn '}${dm(t.end)}</small></div>
    <div class="meter"><i style="width:${clamp(num(u?.progress ?? t.progress), 0, 100)}%"></i><b>${num(u?.progress ?? t.progress)}%</b></div>
    <div class="said">${u ? `${esc(u.done)}${u.issue ? `<em>Vướng: ${esc(u.issue)}</em>` : ''}` : '<span class="muted">Chưa cập nhật trong ngày</span>'}</div>
    <button data-act="update" data-id="${esc(t.id)}">${u ? 'Sửa' : 'Cập nhật'}</button></li>`; }).join('')}</ul>` : '<p class="muted">Không có việc đang mở.</p>'}</section>`).join('') || '<p class="empty">Chưa có thành viên. Hãy thêm người trong mục Dữ liệu.</p>'}`;
}

export function kanbanView() {
  const list = chosen();
  return `<div class="bar"><h2>Kanban</h2>${memberFilter()}<button class="primary" data-act="task-new">Thêm công việc</button></div>
  <div class="board">${STATUSES.map(([key, label]) => { const cards = list.filter((t) => t.status === key).sort(byEnd); return `<section class="col ${key}" data-drop="${key}"><h3>${label}<span>${cards.length}</span></h3>${cards.map((t) => `<article draggable="true" data-id="${esc(t.id)}"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
    <p>${esc(who(t.memberId))}${t.priority === 'high' ? '<b class="tag">Ưu tiên cao</b>' : ''}</p><div class="meter"><i style="width:${clamp(num(t.progress), 0, 100)}%"></i><b>${num(t.progress)}%</b></div>
    <footer><small class="${isLate(t) ? 'late' : ''}">${isLate(t) ? 'Quá hạn ' : 'Hạn '}${dm(t.end)}</small><select data-change="status" data-id="${esc(t.id)}" aria-label="Trạng thái của ${esc(t.title)}">${options(STATUSES, t.status)}</select></footer></article>`).join('') || '<p class="muted">Kéo thẻ vào đây</p>'}</section>`; }).join('')}</div>`;
}
export const setStatus = (id, status) => { const t = store.get('tasks', id); if (t && t.status !== status) quick(() => store.save('tasks', applyStatus(t, status)), `Đã chuyển sang ${nameOf(STATUSES, status)}`); };
export function bindKanban(root) {
  let id = null;
  root.addEventListener('dragstart', (e) => { const c = e.target.closest?.('article'); if (!c) return; id = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); });
  root.addEventListener('dragend', () => { id = null; root.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
  root.addEventListener('dragover', (e) => { const col = e.target.closest?.('[data-drop]'); if (!col || !id) return; e.preventDefault(); root.querySelectorAll('.over').forEach((x) => x !== col && x.classList.remove('over')); col.classList.add('over'); });
  root.addEventListener('drop', (e) => { const col = e.target.closest?.('[data-drop]'); if (!col || !id) return; e.preventDefault(); setStatus(id, col.dataset.drop); id = null; });
}

const dayWidth = () => (ui.zoom === 'day' ? 34 : 12);
export function ganttView() {
  const list = chosen().filter((t) => t.start && t.end), w = dayWidth(), now = today();
  const head = `<div class="bar"><h2>Gantt</h2>${memberFilter()}<div class="seg" role="group" aria-label="Độ rộng"><button data-act="zoom" data-n="day" aria-pressed="${ui.zoom === 'day'}">Ngày</button><button data-act="zoom" data-n="week" aria-pressed="${ui.zoom === 'week'}">Tuần</button></div><button class="primary" data-act="task-new">Thêm công việc</button></div>`;
  if (!list.length) return `${head}<p class="empty">Chưa có công việc nào để vẽ.</p>`;
  const from = monday(list.reduce((m, t) => (t.start < m ? t.start : m), now)), last = list.reduce((m, t) => (t.end > m ? t.end : m), now);
  const total = Math.min(800, Math.max(diffDays(from, last) + 8, ui.zoom === 'day' ? 28 : 84)); ui.start = from;
  const days = Array.from({ length: total }, (_, i) => addDays(from, i));
  const months = []; for (const d of days) { const k = d.slice(0, 7); if (months.at(-1)?.k === k) months.at(-1).n++; else months.push({ k, n: 1 }); }
  const groups = people().map(([id, name]) => ({ name, list: list.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === id).sort((a, b) => (a.start < b.start ? -1 : 1)) })).filter((g) => g.list.length);
  return `${head}<p class="hint">Trên máy tính, kéo thanh để dời lịch, kéo mép phải để đổi hạn xong.</p><div class="gantt" id="gantt" style="--w:${w}px;--n:${total}"><div class="gin">
  <div class="grow ghead"><div class="gname"></div><div class="gtrack">${months.map((m) => `<span class="mon" style="width:${m.n * w}px">${m.n * w > 80 ? `<b>${m.k.slice(5)}/${m.k.slice(0, 4)}</b>` : ''}</span>`).join('')}</div></div>
  <div class="grow ghead days"><div class="gname">Công việc</div><div class="gtrack">${days.map((d) => (ui.zoom === 'day' ? `<span class="${d === now ? 'now' : ''}" style="width:${w}px"><small>${weekday(d)}</small>${d.slice(8)}</span>` : parse(d).getDay() === 1 ? `<span style="width:${7 * w}px">${dm(d)}</span>` : '')).join('')}</div></div>
  ${groups.map((g) => `<div class="grow ggroup"><div class="gname">${esc(g.name)}</div><div class="gtrack"></div></div>${g.list.map((t) => { const x = diffDays(from, t.start), n = Math.max(1, diffDays(t.start, t.end) + 1); return `<div class="grow"><div class="gname"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button></div><div class="gtrack"><div class="gbar ${esc(t.status)}${isLate(t) ? ' overdue' : ''}" data-id="${esc(t.id)}" title="${esc(t.title)}: ${dm(t.start)} đến ${dm(t.end)}, ${num(t.progress)}%" style="left:${x * w}px;width:${n * w - 2}px"><i style="width:${clamp(num(t.progress), 0, 100)}%"></i><b>${num(t.progress)}%</b><u></u></div></div></div>`; }).join('')}`).join('')}
  <div class="gnow" style="--x:${diffDays(from, now)}"></div></div></div>
  <p class="legend"><span class="k doing">Đang làm</span><span class="k blocked">Đang vướng</span><span class="k done">Hoàn thành</span><span class="k todo">Chưa làm</span><span class="k overdue">Viền đỏ: quá hạn</span></p>`;
}
export function bindGantt(root, setBusy) {
  const box = root.querySelector('#gantt'); if (!box) return;
  box.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest('.gbar'); if (!bar || e.pointerType !== 'mouse' || e.button) return;
    const t = store.get('tasks', bar.dataset.id); if (!t) return;
    e.preventDefault(); const w = dayWidth(), x0 = e.clientX, resize = e.target.tagName === 'U', left = parseFloat(bar.style.left), width = parseFloat(bar.style.width); let n = 0;
    const len = diffDays(t.start, t.end);
    setBusy(true); bar.setPointerCapture(e.pointerId);
    const move = (ev) => { n = Math.round((ev.clientX - x0) / w); if (resize) { n = Math.max(n, -len); bar.style.width = `${width + n * w}px`; } else bar.style.left = `${left + n * w}px`; };
    const end = (ev) => {
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end); setBusy(false);
      if (ev.type === 'pointercancel') { store.dispatchEvent(new Event('change')); return; }
      if (!n) { if (Math.abs(ev.clientX - x0) < 4) editTask(t.id); return; }
      quick(() => store.save('tasks', { ...t, start: resize ? t.start : addDays(t.start, n), end: addDays(t.end, n) }), 'Đã đổi lịch');
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
  box.addEventListener('click', (e) => { const bar = e.target.closest('.gbar'); if (bar && e.pointerType !== 'mouse') editTask(bar.dataset.id); });
}
export const scrollToToday = (root) => { const b = root.querySelector('#gantt'); if (b && ui.start) b.scrollLeft = Math.max(0, (diffDays(ui.start, today()) - 4) * dayWidth()); };
