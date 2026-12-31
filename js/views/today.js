// Tab Today | Schedule: tiến độ trong ngày của từng người bên trái, lịch theo giờ của ngày đó bên phải.
import { esc, iso, dm, dmy, dates, weekday } from '../util.js';
import { store } from '../store.js';
import { holidayOn } from '../holidays.js';
import { STATUSES, nameOf, isLate, subsOf } from '../model.js';
import { pill, meter, figure, avatar, plus, subNote, linkList, tagRow } from '../ui.js';
import { canUpdate } from '../access.js';
import { icon } from '../icons.js';
import { ui, head, dayGroup, peopleGroup, isBrief, byEnd, flags, reason, slim, addLike, oldDb, requestsPanel, showAll } from './tasks.js';
import { subBar, subTick } from './subs.js';
import { paneNow, paneSwitch, scheduleView, endsPanel, planChip, dragData, bindSchedule, rememberSchedule } from './schedule.js';
import { remember } from './drag.js';

// Việc nhỏ do người khác giao: hiện trong phần của người giữ, đánh dấu xong tại chỗ. Việc đã xong chỉ hiện trong ngày làm xong.
const givenOn = (day) => store.all('tasks').flatMap((t) => subsOf(t).filter((s) => s.memberId && s.memberId !== t.memberId && (s.done ? s.doneAt && iso(new Date(s.doneAt)) === day : t.start <= day && t.status !== 'done')).map((s) => ({ t, s })));
export function todayView() {
  const day = ui.day, small = isBrief(), pane = paneNow(), team = store.all('members').sort((a, b) => (a.id === store.me ? -1 : b.id === store.me ? 1 : a.name.localeCompare(b.name, 'vi')));
  const seen = team.filter((m) => !ui.member || m.id === ui.member), x = holidayOn(day);
  const title = `${pane === 'plan' ? 'Schedule' : 'Daily progress'}, ${weekday(day)} ${dmy(day)}`, note = x ? `<p class="holnote">${icon('star')}<span><b>${esc(x.name)}</b>${x.start === x.end ? '' : `, ${dates(x.start, x.end)}`}${x.note ? `. ${esc(x.note)}` : ''}</span></p>` : '';
  const top = head([title, paneSwitch(), pane !== 'plan'], dayGroup(), peopleGroup(4)), none = '<p class="empty">No members yet. Add people in Data.</p>';
  if (pane === 'tasks') return `${top}${note}${progress(day, team, small)}`;
  if (!seen.length) return `${top}${note}${none}`;
  return `${top}<div class="duet p-${pane}" style="--n:${seen.length}"><div class="lside">${note}${pane === 'plan' ? endsPanel(day, ui.member) + requestsPanel() : progress(day, team, small)}</div>${scheduleView(day, seen)}</div>`;
}
function progress(day, team, small) {
  const ups = store.all('updates').filter((u) => u.date === day), given = givenOn(day);
  const open = store.all('tasks').filter((t) => (t.start <= day && t.status !== 'done') || ups.some((u) => u.taskId === t.id));
  const groups = [...team, { id: '', name: 'Unassigned', role: '' }]
    .map((m) => ({ m, list: open.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === m.id).sort(byEnd), subs: given.filter((x) => x.s.memberId === m.id) })).filter((g) => (g.list.length || g.m.id) && (!ui.member || g.m.id === ui.member));
  // Số liệu ở trên đi theo người đang chọn. Xem một người thì ô đầu đếm số việc đã cập nhật thay cho số người.
  const seen = ui.member ? groups.flatMap((g) => g.list) : open, withWork = groups.filter((g) => g.m.id && g.list.length), sent = withWork.filter((g) => ups.some((u) => u.memberId === g.m.id));
  const late = seen.filter((t) => isLate(t, day)).length, stuck = seen.filter((t) => t.status === 'blocked').length;
  const update = (t, u, html, cls = '') => (canUpdate(t) ? `<button id="up-${esc(t.id)}" class="${cls}" data-act="update" data-id="${esc(t.id)}"${cls ? ` aria-label="${u ? 'Edit the update for' : 'Update'} ${esc(t.title)}" title="${u ? 'Edit the update' : 'Update'}"` : ''}>${html}</button>` : '');
  const state = (t) => `<span class="st" title="${nameOf(STATUSES, t.status)}">${{ blocked: icon('alert'), done: icon('check') }[t.status] ?? '<i></i>'}<span class="sr">${nameOf(STATUSES, t.status)}</span></span>`;
  const row = (t) => { const u = ups.find((x) => x.taskId === t.id), p = u?.progress ?? t.progress;
    if (small) return slim(t, state(t), planChip(t, day, null, true) + update(t, u, icon('edit'), 'plus') + addLike(t), { p, day, tag: 'li', more: dragData(t) });
    return `<li class="${esc(t.status)}" data-id="${esc(t.id)}"${dragData(t)}><div class="what"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button><small>${pill(t.status, nameOf(STATUSES, t.status))}${flags(t)}<span class="${isLate(t, day) ? 'late' : ''}">${isLate(t, day) ? 'Overdue since ' : 'Due '}${dm(t.end)}</span>${planChip(t, day)}</small>${tagRow(t)}${subBar(t)}</div>
    ${meter(p)}
    <div class="said">${u ? `${esc(u.done)}${u.issue ? `<em>Issue: ${esc(u.issue)}</em>` : ''}` : '<span class="muted">No update for this day</span>'}${u?.issue && u.issue === t.blocker ? '' : reason(t)}${linkList([...new Set([...(u?.links ?? []), ...(t.links ?? [])])])}</div>
    <div class="rowacts">${update(t, u, u ? 'Edit' : 'Update')}${addLike(t)}</div></li>`; };
  const part = ({ t, s }) => `<li class="given"${dragData(t, s)}>${subTick(t, s)}<small>${pill('t-lilac', 'Sub task', 'steps')}<span>of <button class="link" data-act="task" data-id="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button></span>${planChip(t, day, s, small)}${subNote({ ...s, end: s.end || t.end }, s.memberId)}</small></li>`;
  return `<dl class="figures">${ui.member ? figure('t-lilac', 'edit', 'Tasks updated', `${seen.filter((t) => ups.some((u) => u.taskId === t.id)).length}/${seen.length}`) : figure('t-lilac', 'users', 'People updated', `${sent.length}/${withWork.length}`)}${figure('t-blue', 'list', 'Open tasks', seen.filter((t) => t.status !== 'done').length)}${figure(late ? 't-rose' : 't-mint', late ? 'clock' : 'check', 'Overdue', late)}${figure(stuck ? 't-peach' : 't-mint', stuck ? 'alert' : 'check', 'Blocked', stuck)}</dl>
  ${oldDb()}${endsPanel(day, ui.member)}${requestsPanel()}
  <div class="people">${groups.map(({ m, list, subs }) => `<section class="person"><div class="phead">${avatar(m)}<h3>${esc(m.name)}<small>${esc(m.role)}</small></h3>${m.id && list.length ? (ups.some((u) => u.memberId === m.id) ? pill('t-mint', 'Updated', 'check') : pill('t-slate', 'Not updated', 'clock')) : ''}${plus('who', m.id, m.id ? `Add a task for ${m.name}` : 'Add a task without an assignee')}</div>${list.length || subs.length ? `<ul class="rows">${list.map(row).join('')}${subs.map(part).join('')}</ul>` : `<p class="muted">No open tasks.${ui.member ? ` ${showAll()}` : ''}</p>`}</section>`).join('') || '<p class="empty">No members yet. Add people in Data.</p>'}</div>`;
}
export const bindToday = (root, setBusy) => bindSchedule(root, setBusy);
export function rememberToday(root) { const rows = remember(root), slots = rememberSchedule(root); return (next) => { rows?.(next); slots(next); }; }
