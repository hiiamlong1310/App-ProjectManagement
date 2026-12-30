import { esc, today, addDays, diffDays, dm, dmy, monthYear, weekday, parse, monday, newId, num, clamp, splitLinks } from '../util.js';
import { store } from '../store.js';
import { STATUSES, PRIORITIES, nameOf, isLate, applyProgress, applyStatus } from '../model.js';
import { form, people, options, quick, tagFor, pill, meter, figure, avatar, linkList, linkFields, linkProblem } from '../ui.js';
import { isManager, canUpdate } from '../access.js';
import { icon } from '../icons.js';

const addTask = () => (!isManager() ? '' : `<button class="primary" data-act="task-new">${icon('plus')}Add task</button>`);

const who = (id) => store.get('members', id)?.name ?? 'Unassigned';
export const ui = { member: '', zoom: 'day', day: today(), start: null };
const byEnd = (a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0);
const chosen = () => store.all('tasks').filter((t) => !ui.member || t.memberId === ui.member);
export const memberFilter = () => `<label class="inline">Assignee <select id="flt-member" data-change="member">${options(people('Everyone'), ui.member)}</select></label>`;

export function editTask(id) {
  const t = store.get('tasks', id) ?? { id: newId('t'), title: '', memberId: ui.member || store.me, start: today(), end: addDays(today(), 3), status: 'todo', progress: 0, priority: 'normal', note: '' };
  // Member chỉ sửa tiến độ, ghi chú và link trong việc của mình. Việc của người khác thì chỉ xem.
  const tag = tagFor('tasks', t.id), isNew = !store.get('tasks', id), lock = !isManager(), view = !canUpdate(t);
  form({
    title: isNew ? 'Add task' : view ? 'Task details' : 'Edit task',
    fields: [
      { name: 'title', label: 'Task name', value: t.title, required: true, disabled: lock },
      { name: 'memberId', label: 'Assignee', type: 'select', options: people(), value: t.memberId, half: true, disabled: lock },
      { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, value: t.priority, half: true, disabled: lock },
      { name: 'start', label: 'Start date', type: 'date', value: t.start, required: true, half: true, disabled: lock },
      { name: 'end', label: 'Due date', type: 'date', value: t.end, required: true, half: true, disabled: lock },
      { name: 'progress', label: 'Progress', type: 'range', value: t.progress, disabled: view },
      { name: 'blocked', label: 'Blocked, needs help', type: 'check', value: t.status === 'blocked', disabled: view },
      { name: 'note', label: 'Notes', type: 'area', value: t.note, disabled: view },
      ...linkFields(t.links, view),
    ],
    check: (v) => (v.end < v.start ? 'The due date must be on or after the start date.' : linkProblem(v.links)),
    onSave: view ? null : ({ progress, blocked, links, ...rest }, force) => { const v = { ...(lock ? { note: rest.note } : rest), links: splitLinks(links) }; return store.save('tasks', applyProgress({ ...t, ...v, status: num(progress) === 0 && num(t.progress) === 0 && t.status === 'todo' ? 'todo' : t.status === 'blocked' ? 'doing' : t.status }, progress, blocked), tag(force)); },
    onDelete: isNew || lock ? null : () => store.remove('tasks', t.id, tag()),
  });
}

export function dailyUpdate(taskId) {
  const t = store.get('tasks', taskId); if (!t || !canUpdate(t)) return;
  const day = ui.day, id = `${day}_${t.memberId || 'none'}_${t.id}`, u = store.get('updates', id);
  const tagU = tagFor('updates', id), tagT = tagFor('tasks', t.id);
  form({
    title: `Update for ${dm(day)}`,
    fields: [
      { type: 'html', html: `<p class="lead">${esc(t.title)}</p>` },
      { name: 'progress', label: 'Progress', type: 'range', value: u?.progress ?? t.progress },
      { name: 'done', label: 'What was done today', type: 'area', value: u?.done, required: true },
      { name: 'issue', label: 'Issues (leave blank if none)', type: 'area', value: u?.issue, rows: 2 },
      ...linkFields(u?.links),
    ],
    check: (v) => linkProblem(v.links),
    onSave: async (v, force) => {
      const next = { id, date: day, taskId: t.id, memberId: t.memberId, done: v.done, issue: v.issue, progress: num(v.progress), links: splitLinks(v.links) };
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
  const groups = [...store.all('members').sort((a, b) => (a.id === store.me ? -1 : b.id === store.me ? 1 : a.name.localeCompare(b.name, 'vi'))), { id: '', name: 'Unassigned', role: '' }]
    .map((m) => ({ m, list: open.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === m.id).sort(byEnd) })).filter((g) => (g.list.length || g.m.id) && (!ui.member || g.m.id === ui.member));
  const withWork = groups.filter((g) => g.m.id && g.list.length), sent = withWork.filter((g) => ups.some((u) => u.memberId === g.m.id));
  const late = open.filter((t) => isLate(t, day)).length, stuck = open.filter((t) => t.status === 'blocked').length;
  return `<div class="bar"><h2>Daily progress, ${dmy(day)}</h2><div class="stepper"><button data-act="day" data-n="-1" aria-label="Previous day">${icon('prev')}</button><input type="date" id="day" data-change="day" value="${day}" aria-label="Choose a date"><button data-act="day" data-n="1" aria-label="Next day">${icon('next')}</button></div>${memberFilter()}${addTask()}</div>
  <dl class="figures">${figure('t-lilac', 'users', 'People updated', `${sent.length}/${withWork.length}`)}${figure('t-blue', 'list', 'Open tasks', open.filter((t) => t.status !== 'done').length)}${figure(late ? 't-rose' : 't-mint', late ? 'clock' : 'check', 'Overdue', late)}${figure(stuck ? 't-peach' : 't-mint', stuck ? 'alert' : 'check', 'Blocked', stuck)}</dl>
  ${groups.map(({ m, list }) => `<section class="person"><div class="phead">${avatar(m)}<h3>${esc(m.name)}<small>${esc(m.role)}</small></h3>${m.id && list.length ? (ups.some((u) => u.memberId === m.id) ? pill('t-mint', 'Updated', 'check') : pill('t-slate', 'Not updated', 'clock')) : ''}</div>${list.length ? `<ul class="rows">${list.map((t) => {
    const u = ups.find((x) => x.taskId === t.id);
    return `<li class="${esc(t.status)}"><div class="what"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button><small>${pill(t.status, nameOf(STATUSES, t.status))}<span class="${isLate(t, day) ? 'late' : ''}">${isLate(t, day) ? 'Overdue since ' : 'Due '}${dm(t.end)}</span></small></div>
    ${meter(u?.progress ?? t.progress)}
    <div class="said">${u ? `${esc(u.done)}${u.issue ? `<em>Issue: ${esc(u.issue)}</em>` : ''}` : '<span class="muted">No update for this day</span>'}${linkList([...new Set([...(u?.links ?? []), ...(t.links ?? [])])])}</div>
    ${canUpdate(t) ? `<button data-act="update" data-id="${esc(t.id)}">${u ? 'Edit' : 'Update'}</button>` : ''}</li>`; }).join('')}</ul>` : '<p class="muted">No open tasks.</p>'}</section>`).join('') || '<p class="empty">No members yet. Add people in Data.</p>'}`;
}

export function kanbanView() {
  const list = chosen();
  return `<div class="bar"><h2>Kanban</h2>${memberFilter()}${addTask()}</div>
  <div class="board">${STATUSES.map(([key, label]) => { const cards = list.filter((t) => t.status === key).sort(byEnd); return `<section class="col ${key}" data-drop="${key}"><h3>${label}<span>${cards.length}</span></h3>${cards.map((t) => `<article draggable="${canUpdate(t)}" data-id="${esc(t.id)}"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
    <p class="owner">${avatar(store.get('members', t.memberId), true)}${esc(who(t.memberId))}${t.priority === 'high' ? pill('t-butter', 'High priority') : ''}</p>${meter(t.progress)}${linkList(t.links)}
    <footer><small class="${isLate(t) ? 'late' : ''}">${isLate(t) ? 'Overdue since ' : 'Due '}${dm(t.end)}</small><select data-change="status" data-id="${esc(t.id)}" aria-label="Status of ${esc(t.title)}"${canUpdate(t) ? '' : ' disabled'}>${options(STATUSES, t.status)}</select></footer></article>`).join('') || `<p class="muted">${isManager() ? 'Drag a card here' : 'No tasks'}</p>`}</section>`; }).join('')}</div>`;
}
export const setStatus = (id, status) => { const t = store.get('tasks', id); if (t && t.status !== status) quick(() => store.save('tasks', applyStatus(t, status)), `Moved to ${nameOf(STATUSES, status)}`); };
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
  const head = `<div class="bar"><h2>Gantt</h2>${memberFilter()}<div class="seg" role="group" aria-label="Zoom level"><button data-act="zoom" data-n="day" aria-pressed="${ui.zoom === 'day'}">Day</button><button data-act="zoom" data-n="week" aria-pressed="${ui.zoom === 'week'}">Week</button></div>${addTask()}</div>`;
  if (!list.length) return `${head}<p class="empty">No tasks to show yet.</p>`;
  const from = monday(list.reduce((m, t) => (t.start < m ? t.start : m), now)), last = list.reduce((m, t) => (t.end > m ? t.end : m), now);
  const total = Math.min(800, Math.max(diffDays(from, last) + 8, ui.zoom === 'day' ? 28 : 84)); ui.start = from;
  const days = Array.from({ length: total }, (_, i) => addDays(from, i));
  const months = []; for (const d of days) { const k = d.slice(0, 7); if (months.at(-1)?.k === k) months.at(-1).n++; else months.push({ k, n: 1 }); }
  const groups = people().map(([id, name]) => ({ id, name, list: list.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === id).sort((a, b) => (a.start < b.start ? -1 : 1)) })).filter((g) => g.list.length);
  return `${head}${isManager() ? '<p class="hint">On a computer, drag a bar to reschedule it, or drag its right edge to change the due date.</p>' : ''}<div class="gantt${isManager() ? '' : ' locked'}" id="gantt" style="--w:${w}px;--n:${total}"><div class="gin">
  <div class="grow ghead"><div class="gname"></div><div class="gtrack">${months.map((m) => `<span class="mon" style="width:${m.n * w}px">${m.n * w > 80 ? `<b>${monthYear(m.k)}</b>` : ''}</span>`).join('')}</div></div>
  <div class="grow ghead days"><div class="gname">Task</div><div class="gtrack">${days.map((d) => (ui.zoom === 'day' ? `<span class="${d === now ? 'now' : ''}" style="width:${w}px"><small>${weekday(d)}</small>${d.slice(8)}</span>` : parse(d).getDay() === 1 ? `<span style="width:${7 * w}px">${dm(d)}</span>` : '')).join('')}</div></div>
  ${groups.map((g) => `<div class="grow ggroup"><div class="gname">${avatar(store.get('members', g.id), true)}${esc(g.name)}</div><div class="gtrack"></div></div>${g.list.map((t) => { const x = diffDays(from, t.start), n = Math.max(1, diffDays(t.start, t.end) + 1); return `<div class="grow"><div class="gname"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button></div><div class="gtrack"><div class="gbar ${esc(t.status)}${isLate(t) ? ' overdue' : ''}" data-id="${esc(t.id)}" title="${esc(t.title)}: ${dm(t.start)} to ${dm(t.end)}, ${num(t.progress)}%" style="left:${x * w}px;width:${n * w - 2}px"><i style="width:${clamp(num(t.progress), 0, 100)}%"></i><b>${num(t.progress)}%</b><u></u></div></div></div>`; }).join('')}`).join('')}
  <div class="gnow" style="--x:${diffDays(from, now)}"></div></div></div>
  <p class="legend"><span class="k doing">In progress</span><span class="k blocked">Blocked</span><span class="k done">Done</span><span class="k todo">To do</span><span class="k overdue">Red outline: overdue</span></p>`;
}
export function bindGantt(root, setBusy) {
  const box = root.querySelector('#gantt'); if (!box) return;
  box.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest('.gbar'); if (!bar || e.pointerType !== 'mouse' || e.button || !isManager()) return;
    const t = store.get('tasks', bar.dataset.id); if (!t) return;
    e.preventDefault(); const w = dayWidth(), x0 = e.clientX, resize = e.target.tagName === 'U', left = parseFloat(bar.style.left), width = parseFloat(bar.style.width); let n = 0;
    const len = diffDays(t.start, t.end);
    setBusy(true); bar.setPointerCapture(e.pointerId);
    const move = (ev) => { n = Math.round((ev.clientX - x0) / w); if (resize) { n = Math.max(n, -len); bar.style.width = `${width + n * w}px`; } else bar.style.left = `${left + n * w}px`; };
    const end = (ev) => {
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end); setBusy(false);
      if (ev.type === 'pointercancel') { store.dispatchEvent(new Event('change')); return; }
      if (!n) { if (Math.abs(ev.clientX - x0) < 4) editTask(t.id); return; }
      quick(() => store.save('tasks', { ...t, start: resize ? t.start : addDays(t.start, n), end: addDays(t.end, n) }), 'Schedule updated');
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
  box.addEventListener('click', (e) => { const bar = e.target.closest('.gbar'); if (bar && (e.pointerType !== 'mouse' || !isManager())) editTask(bar.dataset.id); });
}
export const scrollToToday = (root) => { const b = root.querySelector('#gantt'); if (b && ui.start) b.scrollLeft = Math.max(0, (diffDays(ui.start, today()) - 4) * dayWidth()); };
