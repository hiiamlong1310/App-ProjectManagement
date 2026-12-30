import { esc, today, addDays, diffDays, dm, dmy, dates, monthYear, weekday, weekNo, isWeekend, parse, monday, newId, num, clamp, splitLinks } from '../util.js';
import { store } from '../store.js';
import { holidays, holidayOn } from '../holidays.js';
import { STATUSES, PRIORITIES, IMPORTANCE, levelOf, nameOf, isLate, applyProgress, applyStatus, askFor, settle } from '../model.js';
import { form, people, options, quick, tagFor, pill, meter, figure, avatar, linkList, linkProblem } from '../ui.js';
import { access, isManager, canUpdate, hasRequests, hasExtras, oldDatabase } from '../access.js';
import { icon } from '../icons.js';
import { dragCards } from './drag.js';

const who = (id) => store.get('members', id)?.name ?? 'Unassigned';
export const ui = { member: '', everyone: false, zoom: 'day', day: today(), start: null };
export const byEnd = (a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0);
export const chosen = () => store.all('tasks').filter((t) => !ui.member || t.memberId === ui.member);

// Vài người hay được giao việc nhất hiện sẵn, mình đứng đầu, còn lại nằm sau nút More. keep: người đang được chọn, luôn hiện.
function team(limit, keep) {
  const n = {}; for (const t of store.all('tasks')) n[t.memberId] = (n[t.memberId] ?? 0) + 1;
  const all = store.all('members').sort((a, b) => (b.id === store.me) - (a.id === store.me) || a.name.localeCompare(b.name, 'vi')), first = (m) => (m.id === store.me ? 2 : m.id === keep ? 1 : 0);
  const top = new Set(all.length > limit + 1 ? [...all].sort((a, b) => first(b) - first(a) || (n[b.id] ?? 0) - (n[a.id] ?? 0)).slice(0, limit) : all);
  return [all.filter((m) => top.has(m)), all.filter((m) => !top.has(m))];
}
const label = (m) => (m.id === store.me ? `${m.name} (me)` : m.name);
// Tên dài viết gọn kiểu N.V. Long để nút người vừa nửa hàng; tên đủ nằm trong chú thích và cho trình đọc màn hình.
export const short = (name) => { const w = name.trim().split(/\s+/); return name.length <= 11 || w.length < 2 ? name : `${w.slice(0, -1).map((x) => [...x][0].toLocaleUpperCase('vi')).join('.')}. ${w.at(-1)}`; };
const brief = (m) => (m.id === store.me ? label(m) : short(m.name));
// Ô Assignee trong form: options hiện sẵn, more hiện khi bấm More.
function assignees(keep, blank) {
  const [top, rest] = team(5, keep), pair = (m) => [m.id, label(m)];
  return { options: [...(keep && !store.get('members', keep) ? [[keep, 'Former member']] : []), ...top.map(pair), ...(blank ? [['', 'Unassigned']] : [])], more: rest.map(pair) };
}

/* ---------- Các lựa chọn của từng màn hình. Màn hình lớn: app.js chuyển khối .options sang thanh bên trái ---------- */
export const head = (title, ...groups) => `<div class="bar"><h2>${title}</h2></div><div class="options" role="group" aria-label="Options">${groups.join('')}</div>`;
const group = (name, title, body, side = '') => `<section class="opt o-${name}"><h3>${title}${side}</h3>${body}</section>`;
const nowButton = (away) => `<button id="opt-now" class="tonow${away ? ' away' : ''}" data-act="now">${icon('today')}Today</button>`;
export function peopleGroup(limit = 9) {
  const [top, rest] = team(limit, ui.member), one = (id, html, name = '') => `<button id="opt-m-${esc(id || 'all')}"${name ? ` title="${esc(name)}" aria-label="${esc(name)}"` : ''} data-act="who" data-id="${esc(id)}" aria-pressed="${ui.member === id}">${html}</button>`;
  return group('people', 'People', `<div class="faces">${one('', `<span class="av sm t-slate" aria-hidden="true">${icon('users')}</span><span>Everyone</span>`)}${[...top, ...(ui.everyone ? rest : [])].map((m) => one(m.id, `${avatar(m, true)}<span>${esc(brief(m))}</span>`, brief(m) === label(m) ? '' : m.name)).join('')}${rest.length ? `<button id="opt-more" class="more" data-act="everyone">${ui.everyone ? 'Show fewer' : `+${rest.length} more`}</button>` : ''}</div>`);
}
// Bảy ngày trong tuần đang xem, từ thứ Hai: thấy ngay thứ, cuối tuần, ngày lễ và hôm nay.
function dayGroup() {
  const day = ui.day, from = monday(day), now = today(), off = holidays();
  return group('day', 'Date', `<div class="whead"><button id="opt-prev" data-act="day" data-n="-7" aria-label="Previous week">${icon('prev')}</button><button id="opt-cal" data-act="pickday" aria-haspopup="dialog" aria-label="Week ${weekNo(day)}, ${dates(from, addDays(from, 6))}. Open the calendar"><b>${dates(from, addDays(from, 6))}</b><small>Week ${weekNo(day)}</small></button><button id="opt-next" data-act="day" data-n="7" aria-label="Next week">${icon('next')}</button></div>
    <div class="week">${Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => { const x = holidayOn(d, off), text = x ? esc(x.name) : d === now ? 'Today' : ''; return `<button id="opt-${d}" data-act="goday" data-n="${d}" class="${isWeekend(d) ? 'we ' : ''}${x ? 'hol ' : ''}${d === now ? 'now' : ''}" aria-pressed="${d === day}"${x ? ` title="${text}"` : ''}><small>${weekday(d)}</small><b>${Number(d.slice(8))}</b><span>${text}</span></button>`; }).join('')}</div>`, nowButton(day !== now));
}
const DUE = 'Due date (CP)';
const HANDOVER = 'This person, a supervisor or an admin must accept first. Until then the task stays with you.';
const now = () => new Date().toISOString();

const usedNames = () => [...new Set(store.all('tasks').sort((a, b) => ((a.updatedAt ?? '') < (b.updatedAt ?? '') ? 1 : -1)).map((t) => t.title))];
const priorityField = (v) => ({ name: 'priority', label: 'Priority', type: 'duo', options: PRIORITIES, value: levelOf(PRIORITIES, v), icon: 'flag', tone: 'butter', half: true });
const importantField = (v) => ({ name: 'important', label: 'Important', type: 'duo', options: IMPORTANCE, value: levelOf(IMPORTANCE, v), icon: 'star', tone: 'lilac', half: true });
const linksField = (v) => ({ name: 'links', label: 'Links to files or reports', type: 'links', value: v });
const noteField = (v) => ({ name: 'note', label: 'Notes', type: 'area', value: v, rows: 2 });
// Lý do kẹt chỉ đi cùng trạng thái Blocked: việc hết kẹt thì bỏ lý do cũ. Bản schema.sql cũ không cho Member ghi mục này.
const withReason = (t, why) => { const b = t.status === 'blocked' ? why ?? t.blocker ?? '' : ''; return !hasExtras() || b === (t.blocker ?? '') ? t : { ...t, blocker: b }; };
const reason = (t) => (t.status === 'blocked' && t.blocker ? `<p class="stuck">${icon('alert')}<span>${esc(t.blocker)}</span></p>` : '');
const flags = (t) => [t.priority === 'high' ? ['t-butter', 'High priority', 'flag'] : 0, t.important === 'high' ? ['t-lilac', 'Important', 'star'] : 0].filter(Boolean).map(([tone, l, ic]) => pill(`${tone} mark`, l, ic)).join('');

// Tạo nhanh: chỉ cần gõ tên. Mọi mục khác đã có sẵn lựa chọn mặc định, bấm để đổi.
export function newTask() {
  const id = newId('t'), day = today(), lock = !isManager();
  const f = form({
    title: 'New task', saveLabel: 'Create task', done: (v) => (lock && v.memberId !== store.me ? `Task created. Waiting for ${who(v.memberId)} to accept` : 'Task created'), wide: true,
    fields: [
      { name: 'title', label: 'Task name', value: '', required: true, auto: 'off', names: usedNames() },
      { name: 'memberId', label: 'Assignee', type: 'person', ...assignees(store.me, !lock), value: store.me, hint: lock ? HANDOVER : '' },
      { type: 'dates', label: 'Start date', label2: DUE, start: day, end: addDays(day, 1) },
      priorityField(), importantField(), linksField([]), noteField(''),
    ],
    check: checkTask,
    onSave: ({ links, start, end, ...v }) => {
      const t = { id, memberId: store.me, status: 'todo', progress: 0, start, end }, all = { ...v, start, end, links: splitLinks(links) };
      return store.save('tasks', lock ? askFor(t, all, store.me, now()) : { ...t, ...all });
    },
  });
  if (lock) f.addEventListener('change', () => { f.querySelector('#h-memberId').hidden = f.elements.memberId.value === store.me; });
}
const checkTask = (v) => (v.end < v.start ? 'The due date must be on or after the start date.' : linkProblem(v.links));

export function editTask(id) {
  const t = store.get('tasks', id); if (!t) return;
  // Việc của mình: Member sửa ngay được tên, ưu tiên, tiến độ, ghi chú, link. Đổi ngày, giao người khác, xóa thì gửi yêu cầu. Việc của người khác thì chỉ xem.
  const tag = tagFor('tasks', t.id), view = !canUpdate(t), ask = !isManager(), lock = view || (ask && !hasRequests()), asks = Object.entries(t.asks ?? {});
  const only = (off, field, html) => (off ? { label: field.label, half: field.half, name: field.name, fixed: html } : field);
  const f = form({
    title: view ? 'Task details' : 'Edit task', wide: true, side: diary(t), done: (v) => (ask && !lock && (v.start !== t.start || v.end !== t.end || v.memberId !== t.memberId) ? 'Saved. Your request was sent for approval' : 'Saved'),
    fields: [
      ...(asks.length ? [{ type: 'html', html: `<div class="warn">${asks.map(([kind, a]) => `<p>${icon('clock')}<span>Waiting for approval: ${esc(describe(t, kind, a))}</span></p>`).join('')}</div>` }] : []),
      only(lock, { name: 'title', label: 'Task name', value: t.title, required: true, auto: 'off', names: usedNames() }, esc(t.title)),
      only(lock, { name: 'memberId', label: 'Assignee', type: 'person', ...assignees(t.memberId, !ask || !t.memberId), value: t.memberId, hint: ask ? HANDOVER : '' }, avatar(store.get('members', t.memberId), true) + esc(who(t.memberId))),
      ...(lock ? [{ name: 'start', label: 'Start date', half: true, fixed: esc(dmy(t.start)) }, { name: 'end', label: DUE, half: true, fixed: esc(dmy(t.end)) }] : [{ type: 'dates', label: 'Start date', label2: DUE, start: t.start, end: t.end }]),
      ...(ask && !lock ? [{ type: 'html', html: '<div class="why" hidden><p class="tip">A supervisor or an admin must approve new dates. The current dates stay until then.</p>' }, { name: 'why', label: 'Reason for the new dates (optional)', value: '' }, { type: 'html', html: '</div>' }] : []),
      only(lock, priorityField(t.priority), nameOf(PRIORITIES, levelOf(PRIORITIES, t.priority))), only(lock || !hasExtras(), importantField(t.important), nameOf(IMPORTANCE, levelOf(IMPORTANCE, t.important))),
      only(view, { name: 'progress', label: 'Progress', type: 'progress', value: t.progress }, `<div class="${esc(t.status)}">${meter(t.progress)}</div>`),
      ...(!view ? [{ type: 'blocked', value: t.status === 'blocked', reason: t.blocker, why: hasExtras() }] : t.status === 'blocked' ? [{ name: 'blocked', label: 'Blocked, needs help', fixed: esc(t.blocker || 'No reason given') }] : []),
      only(view, linksField(t.links), linkList(t.links) || 'No links'), only(view, noteField(t.note), esc(t.note) || 'No notes'),
    ],
    check: checkTask,
    onSave: view ? null : async ({ progress, blocked, blocker, links, ...rest }, force) => {
      let cur = t; if (force && ask) { await store.refresh(); cur = store.get('tasks', t.id) ?? t; } // ghi đè nhưng không kéo lùi phần đã được duyệt
      const v = { ...(lock ? { note: rest.note } : rest), links: splitLinks(links) };
      const next = lock ? { ...cur, ...v } : ask ? askFor({ ...cur, start: t.start, end: t.end, memberId: t.memberId }, v, store.me, now()) : settle(cur, v);
      if (ask) Object.assign(next, { start: cur.start, end: cur.end, memberId: cur.memberId });
      return store.save('tasks', withReason(applyProgress({ ...next, status: num(progress) === 0 && num(t.progress) === 0 && t.status === 'todo' ? 'todo' : t.status === 'blocked' ? 'doing' : t.status }, progress, blocked), blocker), tag(force));
    },
    onDelete: lock || (ask && t.asks?.remove) ? null : ask ? () => store.save('tasks', { ...t, asks: { ...t.asks, remove: { by: store.me, at: now() } } }, tag()) : () => store.remove('tasks', t.id, tag()),
    ...(ask ? { del: ['Ask to delete', 'Click again to send', 'Request sent. A supervisor or an admin will decide'] } : {}),
  });
  if (ask && !lock) f.addEventListener('change', () => {
    f.querySelector('.why').hidden = f.elements.end.value === t.end && f.elements.start.value === t.start;
    f.querySelector('#h-memberId').hidden = f.elements.memberId.value === t.memberId;
  });
}

// Nhật ký của công việc: ngày nào, ai làm gì, vướng gì. Lấy từ các báo cáo nhập ở màn hình Today, mới nhất ở trên.
function diary(t) {
  const list = store.all('updates').filter((u) => u.taskId === t.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!list.length) return '<p class="nodiary">No daily updates yet. Add one from the Today screen.</p>';
  return `<aside class="diary" aria-labelledby="diary-h"><h3 id="diary-h">Daily updates<span>${list.length}</span></h3><ol tabindex="0" aria-labelledby="diary-h">${list.map((u) => { const m = store.get('members', u.memberId), p = clamp(num(u.progress), 0, 100); return `<li class="${u.issue ? 'bad' : ''}"><p class="when"><b>${weekday(u.date)}, ${dmy(u.date)}</b><output>${p}%</output></p><p class="by">${avatar(m, true)}${esc(m?.name ?? 'Former member')}</p>${u.done ? `<p class="did">${esc(u.done)}</p>` : ''}${u.issue ? `<p class="stuck">${icon('alert')}<span>${esc(u.issue)}</span></p>` : ''}${linkList(u.links)}</li>`; }).join('')}</ol></aside>`;
}

/* ---------- Yêu cầu chờ duyệt ---------- */
const range = (t, a) => [a.end !== t.end ? `${DUE.toLowerCase().replace('cp', 'CP')} ${dm(t.end)} to ${dm(a.end)}` : '', a.start !== t.start ? `start date ${dm(t.start)} to ${dm(a.start)}` : ''].filter(Boolean).join(', ') || 'no change to the dates';
const describe = (t, kind, a) => (kind === 'dates' ? range(t, a) : kind === 'remove' ? 'delete this task' : `give this task to ${a.to === access.memberId ? 'you' : who(a.to)}`);
const requests = () => store.all('tasks').flatMap((t) => Object.entries(t.asks ?? {}).map(([kind, a]) => ({ t, kind, a }))).sort((x, y) => (x.a.at < y.a.at ? -1 : 1));
const forMe = ({ kind, a }) => isManager() || (kind === 'assign' && a.to === access.memberId);
export const toDecide = () => requests().filter(forMe);
function requestsPanel() {
  const decide = toDecide(), mine = requests().filter((r) => !forMe(r) && r.t.memberId === access.memberId), since = new Date(Date.now() - 3 * 864e5).toISOString();
  const answers = access.memberId ? store.all('tasks').filter((t) => t.answer?.to === access.memberId && t.answer.by !== access.memberId && t.answer.at > since).sort((a, b) => (a.answer.at < b.answer.at ? 1 : -1)) : [];
  if (!decide.length && !mine.length && !answers.length) return '';
  const row = (t, by, text, more, acts, tone = '') => `<li class="${tone}">${avatar(store.get('members', by), true)}<div><p>${text}</p><small>${more}</small></div><div class="acts">${acts}</div></li>`;
  const task = (t) => `<button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>`;
  const data = ({ t, kind, a }) => `data-id="${esc(t.id)}" data-n="${kind}" data-at="${esc(a.at)}"`;
  const WANT = { dates: 'wants to change the dates of', remove: 'wants to delete', assign: 'wants to hand over' }, DID = { dates: 'the new dates of', remove: 'deleting', assign: 'the handover of' };
  return `${decide.length ? `<section class="panel asks"><h3>${icon('clock')}Waiting for your approval<span>${decide.length}</span></h3><ul>${decide.map((r) => { const { t, kind, a } = r, own = kind === 'assign' && a.to === access.memberId;
    return row(t, a.by, `<b>${esc(who(a.by))}</b> ${WANT[kind]} ${task(t)}`, `${esc(describe(t, kind, a).replace(/^./, (c) => c.toUpperCase()))}${a.why ? `. Reason: ${esc(a.why)}` : ''}`, `<button data-act="decline" ${data(r)}>${icon('close')}Decline</button><button class="primary" data-act="accept" ${data(r)}>${icon('check')}${own ? 'Accept' : 'Approve'}</button>`); }).join('')}</ul></section>` : ''}
  ${mine.length || answers.length ? `<section class="panel asks"><h3>Your requests</h3><ul>${mine.map((r) => row(r.t, r.kind === 'assign' ? r.a.to : r.a.by, task(r.t), `${pill('t-butter', 'Waiting', 'clock')} ${esc(describe(r.t, r.kind, r.a))}`, `<button data-act="withdraw" ${data(r)}>Withdraw</button>`)).join('')}${answers.map((t) => row(t, t.answer.by, task(t), `${t.answer.ok ? pill('t-mint', 'Approved', 'check') : pill('t-rose', 'Declined', 'close')} ${esc(who(t.answer.by))} ${t.answer.ok ? 'approved' : 'declined'} ${DID[t.answer.kind] ?? 'your request'} this task`, '')).join('')}</ul></section>` : ''}`;
}
const SAID = { dates: ['Dates changed', 'Dates kept'], remove: ['Task deleted', 'Task kept'], assign: ['Task handed over', 'Handover declined'] };
export const decide = (d, ok) => quick(() => store.decide(d.id, d.n, ok, d.at), SAID[d.n]?.[ok ? 0 : 1]);
export const withdraw = (d) => { const t = store.get('tasks', d.id); if (!t?.asks?.[d.n]) return; const { [d.n]: _, ...asks } = t.asks; return quick(() => store.save('tasks', { ...t, asks }), 'Request withdrawn'); };

export function dailyUpdate(taskId) {
  const t = store.get('tasks', taskId); if (!t || !canUpdate(t)) return;
  const day = ui.day, id = `${day}_${t.memberId || 'none'}_${t.id}`, u = store.get('updates', id);
  const tagU = tagFor('updates', id), tagT = tagFor('tasks', t.id);
  form({
    title: `Update for ${dm(day)}`,
    fields: [
      { type: 'html', html: `<p class="lead">${esc(t.title)}</p>` },
      { name: 'progress', label: 'Progress', type: 'progress', value: u?.progress ?? t.progress },
      { name: 'done', label: 'What was done today', type: 'area', value: u?.done, required: true },
      { name: 'issue', label: 'Issues (leave blank if none)', type: 'area', value: u?.issue, rows: 2 },
      linksField(u?.links),
    ],
    check: (v) => linkProblem(v.links),
    onSave: async (v, force) => {
      const next = { id, date: day, taskId: t.id, memberId: t.memberId, done: v.done, issue: v.issue, progress: num(v.progress), links: splitLinks(v.links) };
      // Ghi bù cho ngày cũ thì không kéo lùi tiến độ hiện tại của công việc.
      const newer = store.all('updates').some((x) => x.taskId === t.id && x.date > day);
      if (!newer) await store.save('tasks', withReason(applyProgress({ ...t, status: t.status === 'blocked' ? 'doing' : t.status }, v.progress, !!v.issue), v.issue.slice(0, 300)), tagT(force));
      await store.save('updates', next, tagU(force));
    },
  });
}

export const oldDb = () => (oldDatabase() ? `<p class="warn"><b>The database needs an update.</b> Run the latest supabase/schema.sql in the Supabase SQL Editor. Until then, members cannot ${hasRequests() ? 'change Important or write why a task is blocked' : 'create tasks or send requests'}. Your data is kept.</p>` : '');

export function todayView() {
  const day = ui.day, ups = store.all('updates').filter((u) => u.date === day);
  const open = store.all('tasks').filter((t) => (t.start <= day && t.status !== 'done') || ups.some((u) => u.taskId === t.id));
  const groups = [...store.all('members').sort((a, b) => (a.id === store.me ? -1 : b.id === store.me ? 1 : a.name.localeCompare(b.name, 'vi'))), { id: '', name: 'Unassigned', role: '' }]
    .map((m) => ({ m, list: open.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === m.id).sort(byEnd) })).filter((g) => (g.list.length || g.m.id) && (!ui.member || g.m.id === ui.member));
  const withWork = groups.filter((g) => g.m.id && g.list.length), sent = withWork.filter((g) => ups.some((u) => u.memberId === g.m.id));
  const late = open.filter((t) => isLate(t, day)).length, stuck = open.filter((t) => t.status === 'blocked').length;
  const x = holidayOn(day);
  return `${head(`Daily progress, ${weekday(day)} ${dmy(day)}`, dayGroup(), peopleGroup(4))}
  ${x ? `<p class="holnote">${icon('star')}<span><b>${esc(x.name)}</b>${x.start === x.end ? '' : `, ${dates(x.start, x.end)}`}${x.note ? `. ${esc(x.note)}` : ''}</span></p>` : ''}
  <dl class="figures">${figure('t-lilac', 'users', 'People updated', `${sent.length}/${withWork.length}`)}${figure('t-blue', 'list', 'Open tasks', open.filter((t) => t.status !== 'done').length)}${figure(late ? 't-rose' : 't-mint', late ? 'clock' : 'check', 'Overdue', late)}${figure(stuck ? 't-peach' : 't-mint', stuck ? 'alert' : 'check', 'Blocked', stuck)}</dl>
  ${oldDb()}${requestsPanel()}
  <div class="people">${groups.map(({ m, list }) => `<section class="person"><div class="phead">${avatar(m)}<h3>${esc(m.name)}<small>${esc(m.role)}</small></h3>${m.id && list.length ? (ups.some((u) => u.memberId === m.id) ? pill('t-mint', 'Updated', 'check') : pill('t-slate', 'Not updated', 'clock')) : ''}</div>${list.length ? `<ul class="rows">${list.map((t) => {
    const u = ups.find((x) => x.taskId === t.id);
    return `<li class="${esc(t.status)}" data-id="${esc(t.id)}"><div class="what"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button><small>${pill(t.status, nameOf(STATUSES, t.status))}${flags(t)}<span class="${isLate(t, day) ? 'late' : ''}">${isLate(t, day) ? 'Overdue since ' : 'Due '}${dm(t.end)}</span></small></div>
    ${meter(u?.progress ?? t.progress)}
    <div class="said">${u ? `${esc(u.done)}${u.issue ? `<em>Issue: ${esc(u.issue)}</em>` : ''}` : '<span class="muted">No update for this day</span>'}${u?.issue && u.issue === t.blocker ? '' : reason(t)}${linkList([...new Set([...(u?.links ?? []), ...(t.links ?? [])])])}</div>
    ${canUpdate(t) ? `<button data-act="update" data-id="${esc(t.id)}">${u ? 'Edit' : 'Update'}</button>` : ''}</li>`; }).join('')}</ul>` : '<p class="muted">No open tasks.</p>'}</section>`).join('') || '<p class="empty">No members yet. Add people in Data.</p>'}</div>`;
}

export function kanbanView() {
  const list = chosen();
  return `${head('Kanban', peopleGroup())}
  <div class="board">${STATUSES.map(([key, label]) => { const cards = list.filter((t) => t.status === key).sort(byEnd); return `<section class="col ${key}" data-drop="${key}"><h3>${label}<b>${cards.length}</b></h3><div class="cards" data-keep="${key}">${cards.map((t) => { const can = canUpdate(t), wait = Object.keys(t.asks ?? {}).length; return `<article class="card" data-id="${esc(t.id)}" data-end="${esc(t.end)}"${can ? ' data-move' : ''}>${flags(t) || wait ? `<p class="flags">${flags(t)}${wait ? pill('t-slate mark', 'Waiting for approval', 'clock') : ''}</p>` : ''}<button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
    <p class="owner">${avatar(store.get('members', t.memberId), true)}${esc(who(t.memberId))}</p>${meter(t.progress)}${reason(t)}${linkList(t.links)}
    <footer><small class="${isLate(t) ? 'late' : ''}">${isLate(t) ? 'Overdue since ' : 'Due '}${dm(t.end)}</small><select data-change="status" data-id="${esc(t.id)}" aria-label="Status of ${esc(t.title)}"${can ? '' : ' disabled'}>${options(STATUSES, t.status)}</select></footer></article>`; }).join('')}<p class="muted">${isManager() ? 'Drag a card here' : 'No tasks'}</p></div></section>`; }).join('')}</div>`;
}
export const setStatus = async (id, status) => {
  const t = store.get('tasks', id); if (!t || t.status === status) return;
  if (await quick(() => store.save('tasks', withReason(applyStatus(t, status))), `Moved to ${nameOf(STATUSES, status)}`) && status === 'blocked' && hasExtras()) askReason(id);
};
// Vừa chuyển sang Blocked: hỏi lý do, bỏ qua được. Thẻ đã nằm ở cột mới rồi nên đóng hộp thoại không mất gì.
function askReason(id) {
  const t = store.get('tasks', id), tag = tagFor('tasks', id);
  form({ title: 'What is blocking this task?', saveLabel: 'Save reason', cancel: 'Skip', done: (v) => (v.blocker ? 'Reason saved' : ''), fields: [{ type: 'html', html: `<p class="lead">${esc(t.title)}</p>` }, { name: 'blocker', label: 'Reason (optional)', value: t.blocker, type: 'area', rows: 2, max: 300 }],
    onSave: async (v, force) => { if (v.blocker) await store.save('tasks', { ...(force ? store.get('tasks', id) : t), blocker: v.blocker }, tag(force)); } });
}
export const bindKanban = (root, setBusy) => dragCards(root, { setBusy, onMove: setStatus });

const dayWidth = () => (ui.zoom === 'day' ? 34 : 12);
// Số ngày vừa khít bề ngang đang có (trừ lề và cột tên), để màn hình rộng không bị trống.
const fitDays = () => Math.ceil((document.getElementById('view').clientWidth - 72 - (innerWidth >= 1680 ? 340 : innerWidth > 900 ? 260 : 132)) / dayWidth());
export function ganttView() {
  const list = chosen().filter((t) => t.start && t.end), w = dayWidth(), now = today();
  const top = head('Gantt', group('zoom', 'Time scale', `<div class="seg">${[['day', 'Day'], ['week', 'Week']].map(([k, l]) => `<button id="opt-z-${k}" data-act="zoom" data-n="${k}" aria-pressed="${ui.zoom === k}">${l}</button>`).join('')}</div>`, nowButton(false)), peopleGroup());
  if (!list.length) return `${top}<p class="empty">No tasks to show yet.</p>`;
  const from = monday(list.reduce((m, t) => (t.start < m ? t.start : m), now)), last = list.reduce((m, t) => (t.end > m ? t.end : m), now);
  const total = Math.min(800, Math.max(diffDays(from, last) + 8, fitDays(), 28)); ui.start = from;
  const days = Array.from({ length: total }, (_, i) => addDays(from, i));
  const months = []; for (const d of days) { const k = d.slice(0, 7); if (months.at(-1)?.k === k) months.at(-1).n++; else months.push({ k, n: 1 }); }
  const groups = people().map(([id, name]) => ({ id, name, list: list.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === id).sort((a, b) => (a.start < b.start ? -1 : 1)) })).filter((g) => g.list.length);
  // Ngày lễ trong khoảng đang vẽ: tô cả cột và ghi tên ở một hàng riêng, tên được tràn sang phải tới ngày lễ kế tiếp.
  const end = addDays(from, total - 1), off = holidays().filter((x) => x.end >= from && x.start <= end).map((x) => ({ ...x, at: Math.max(0, diffDays(from, x.start)), n: diffDays(x.start < from ? from : x.start, x.end > end ? end : x.end) + 1 }));
  const tip = (x) => esc(`${x.name}, ${dates(x.start, x.end)}${x.note ? `. ${x.note}` : ''}`);
  const dayCell = (d) => { const x = holidayOn(d, off); return `<span class="${isWeekend(d) ? 'we ' : ''}${x ? 'hol ' : ''}${d === now ? 'now' : ''}" style="width:${w}px"${x ? ` title="${tip(x)}"` : ''}><small>${weekday(d)}</small>${d.slice(8)}</span>`; };
  const weekCell = (d) => `<span class="${d === monday(now) ? 'now' : ''}" style="width:${7 * w}px" title="Week ${weekNo(d)}: ${dates(d, addDays(d, 6))}"><b>Week ${weekNo(d)}</b><small>${dm(d)}</small></span>`;
  return `${top}${isManager() ? '<p class="hint">On a computer, drag a bar to reschedule it, or drag its right edge to change the due date.</p>' : ''}<div class="gantt${isManager() ? '' : ' locked'}" id="gantt" style="--w:${w}px;--n:${total};--top:${off.length ? 94 : 68}px"><div class="gin">
  <div class="gshade" aria-hidden="true">${off.map((x) => `<i style="--at:${x.at};--len:${x.n}"></i>`).join('')}</div>
  <div class="grow ghead"><div class="gname"></div><div class="gtrack">${months.map((m) => `<span class="mon" style="width:${m.n * w}px">${m.n * w > 80 ? `<b>${monthYear(m.k)}</b>` : ''}</span>`).join('')}</div></div>
  ${off.length ? `<div class="grow ghead hols"><div class="gname">Holidays</div><div class="gtrack">${off.map((x, i) => `<b title="${tip(x)}" style="left:${x.at * w}px;min-width:${x.n * w}px;max-width:${((off[i + 1]?.at ?? total) - x.at) * w}px">${esc(x.name)}</b>`).join('')}</div></div>` : ''}
  <div class="grow ghead days"><div class="gname">Task</div><div class="gtrack">${days.map((d) => (ui.zoom === 'day' ? dayCell(d) : parse(d).getDay() === 1 ? weekCell(d) : '')).join('')}</div></div>
  ${groups.map((g) => `<div class="grow ggroup"><div class="gname">${avatar(store.get('members', g.id), true)}${esc(g.name)}</div><div class="gtrack"></div></div>${g.list.map((t) => { const x = diffDays(from, t.start), n = Math.max(1, diffDays(t.start, t.end) + 1); return `<div class="grow"><div class="gname"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button></div><div class="gtrack"><div class="gbar ${esc(t.status)}${isLate(t) ? ' overdue' : ''}" data-id="${esc(t.id)}" title="${esc(t.title)}: ${dm(t.start)} to ${dm(t.end)}, ${num(t.progress)}%" style="left:${x * w}px;width:${n * w - 2}px;--p:${clamp(num(t.progress), 0, 100)}"><i></i><b>${num(t.progress)}%</b><u></u></div></div></div>`; }).join('')}`).join('')}
  <div class="gnow" style="--x:${diffDays(from, now)}"></div></div></div>
  <p class="legend"><span class="k doing">In progress</span><span class="k blocked">Blocked</span><span class="k done">Done</span><span class="k todo">To do</span><span class="k overdue">Red outline: overdue</span><span class="k weekend">Weekend</span><span class="k holiday">Holiday</span></p>`;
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
      quick(() => store.save('tasks', settle(t, { memberId: t.memberId, start: resize ? t.start : addDays(t.start, n), end: addDays(t.end, n) })), 'Schedule updated');
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
  box.addEventListener('click', (e) => { const bar = e.target.closest('.gbar'); if (bar && (e.pointerType !== 'mouse' || !isManager())) editTask(bar.dataset.id); });
}
export const scrollToToday = (root, behavior = 'instant') => { const b = root.querySelector('#gantt'); if (b && ui.start) b.scrollTo({ left: Math.max(0, (diffDays(ui.start, today()) - Math.max(3, Math.floor(fitDays() * .3))) * dayWidth()), behavior }); };
