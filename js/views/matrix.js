// Tab Eisenhower: trục đứng là Priority, trục ngang là Important. Kéo thẻ sang ô khác, hoặc bấm cờ và sao trên thẻ, để xếp lại.
import { esc, dm } from '../util.js';
import { store } from '../store.js';
import { STATUSES, PRIORITIES, IMPORTANCE, levelOf, nameOf, isLate } from '../model.js';
import { quick, pill, meter, avatar, plus, tagRow } from '../ui.js';
import { canUpdate, hasExtras } from '../access.js';
import { icon } from '../icons.js';
import { isOpen } from '../stats.js';
import { head, peopleGroup, tagGroup, chosen, byEnd, short, isBrief, slimCard, addLike, alone } from './tasks.js';
import { subBar } from './subs.js';
import { dragCards } from './drag.js';

// Thứ tự ở đây là thứ tự trên điện thoại (xếp dọc): ô cần làm trước nằm trên cùng.
export const QUADS = [
  { key: 'q-do', name: 'Do first', tone: 't-rose', priority: 'high', important: 'high' },
  { key: 'q-plan', name: 'Schedule', tone: 't-lilac', priority: 'normal', important: 'high' },
  { key: 'q-hand', name: 'Delegate', tone: 't-butter', priority: 'high', important: 'low' },
  { key: 'q-later', name: 'Later', tone: 't-slate', priority: 'normal', important: 'low' },
];
const quadOf = (t) => QUADS.find((q) => q.priority === levelOf(PRIORITIES, t.priority) && q.important === levelOf(IMPORTANCE, t.important));
const says = (q) => `${nameOf(PRIORITIES, q.priority)} priority, ${nameOf(IMPORTANCE, q.important).toLowerCase()} importance`;

function card(t) {
  const can = canUpdate(t), m = store.get('members', t.memberId);
  const mark = (field, on, label, ic, tone, off) => `<button id="mk-${field[0]}-${esc(t.id)}" class="mini ${tone}" data-act="mark" data-id="${esc(t.id)}" data-n="${field}" aria-pressed="${on}" aria-label="${label}: ${esc(t.title)}" title="${label}"${off ? ' disabled' : ''}>${icon(ic)}</button>`;
  return `<article class="card duty" data-id="${esc(t.id)}" data-end="${esc(t.end)}"${can ? ' data-move' : ''}><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
    <p class="owner">${avatar(m, true)}<span title="${esc(m?.name ?? '')}">${esc(m ? short(m) : 'Unassigned')}</span><small class="${isLate(t) ? 'late' : ''}">${isLate(t) ? 'Overdue ' : 'Due '}${dm(t.end)}</small>${addLike(t)}</p>${tagRow(t, 3)}${subBar(t)}
    <footer class="${esc(t.status)}">${pill(t.status, nameOf(STATUSES, t.status))}${meter(t.progress)}${can ? `<span class="minis">${mark('priority', t.priority === 'high', 'High priority', 'flag', 't-butter')}${mark('important', t.important === 'high', 'High importance', 'star', 't-lilac', !hasExtras())}</span>` : ''}</footer></article>`;
}
export function matrixView() {
  const list = chosen().filter(isOpen).sort(byEnd), draw = isBrief() ? (t) => slimCard(t, true) : card;
  return `${head('Eisenhower', peopleGroup(), tagGroup())}
  <p class="hint"><span class="mouse">Drag a task to another box, or use its flag and star, to change Priority and Important.</span><span class="touch">Use the flag and star on a task to change Priority and Important.</span> Done tasks are not shown.</p>
  ${alone(list, 'open tasks')}<div class="matrix"><div class="axis-y" aria-hidden="true"><span>High</span><b>Priority</b><span>Normal</span></div>
  ${QUADS.map((q) => { const cards = list.filter((t) => quadOf(t) === q); return `<section class="col ${q.key} ${q.tone}" data-drop="${q.key}" aria-label="${q.name}. ${says(q)}"><h3><span>${q.name}<small>${says(q)}</small></span><b>${cards.length}</b>${plus('quad', q.key, `Add a task to ${q.name}`)}</h3><div class="cards" data-keep="${q.key}">${cards.map(draw).join('')}<p class="muted">No tasks here</p></div></section>`; }).join('')}
  <div class="axis-x" aria-hidden="true"><span>Low</span><b>Important</b><span>High</span></div></div>`;
}
const place = (t, { priority, important }) => { const next = { ...t, priority, important: hasExtras() ? important : t.important }; return quick(() => store.save('tasks', next), `Moved to ${quadOf(next).name}`); };
export const toggleMark = (id, field) => {
  const t = store.get('tasks', id); if (!t || !canUpdate(t)) return;
  const now = { priority: levelOf(PRIORITIES, t.priority), important: levelOf(IMPORTANCE, t.important) }, base = { priority: 'normal', important: 'low' }[field];
  return place(t, { ...now, [field]: now[field] === 'high' ? base : 'high' });
};
export const bindMatrix = (root, setBusy) => dragCards(root, { setBusy, onMove: (id, key) => { const t = store.get('tasks', id); return t && place(t, QUADS.find((q) => q.key === key)); } });
