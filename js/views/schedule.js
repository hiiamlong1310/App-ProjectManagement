// Lịch theo giờ của một ngày: mỗi người một cột, mỗi khối giờ là một công việc. Kéo công việc từ danh sách vào, kéo khối để dời, kéo mép để đổi giờ.
// Thao tác kéo nào cũng có cách khác: bấm khối giờ hoặc nút Plan để chọn giờ trong khung nhỏ, bàn phím thì dùng phím mũi tên.
import { esc, today, addDays, weekday, dm, plain, clamp, newId } from '../util.js';
import { store } from '../store.js';
import { STATUSES, nameOf, subsOf, isLate } from '../model.js';
import { STEP, DAY, planId, clock, hoursOf, spell, hrs, place, stretch, lanes, freeAt, inside, daySum, slotsOf, moment, momentOf, timeOf, finishOf } from '../plan.js';
import { planNow, shiftOn, usualShift } from '../hours.js';
import { avatar, called, toast, quick, flash, calm, options, message } from '../ui.js';
import { canPlan, canCreate, canUpdate, hasPlans } from '../access.js';
import { icon } from '../icons.js';
import { float, closeFloat, floating, replace, marked, spoken } from '../pickers.js';
import { EASE, pull, session } from './drag.js';
import { ui, planner, editTask, dailyUpdate, createTask, chainOf, nick } from './tasks.js';

const LEAST = 20, HOUR = 60; // khối ngắn vẫn chiếm chỗ như 20 phút để đọc được tên; độ dài khi chưa đoán được
const LENS = [[30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h']];
const byId = (id) => document.getElementById(id);
const find = (id) => planNow().list.find((b) => b.id === id);
const onDay = (day, who, skip) => planNow().list.filter((b) => b.day === day && b.who === who && b.id !== skip);
const nameFor = (t, s) => (s ? s.title : t.title);
const over = (t, s) => t.status === 'done' || !!s?.done;
const line = (from, to) => `--from:${from};--len:${to - from}`;

/* ---------- Chia màn hình Today: danh sách việc, lịch, hoặc cả hai. Nhớ trên từng máy ---------- */
export const roomy = matchMedia('(min-width:1100px)'); // hẹp hơn thì không đủ chỗ cho cả hai
let pane = (() => { try { return localStorage.getItem('pm-pane') ?? 'both'; } catch { return 'both'; } })();
export const paneNow = () => (!hasPlans() ? 'tasks' : pane === 'both' && !roomy.matches ? 'tasks' : pane);
export function setPane(p) { pane = p; try { localStorage.setItem('pm-pane', p); } catch { /* chỉ nhớ tới khi đóng app */ } }
export const needPlan = () => { if (paneNow() === 'tasks') pane = roomy.matches ? 'both' : 'plan'; }; // mở tạm phần lịch, không đổi lựa chọn đã nhớ
export const paneSwitch = () => (hasPlans() ? `<div class="seg panes" role="group" aria-label="What to show">${[['tasks', 'Tasks'], ...(roomy.matches ? [['both', 'Both']] : []), ['plan', 'Schedule']].map(([k, l]) => `<button id="pane-${k}" data-act="pane" data-n="${k}" aria-pressed="${paneNow() === k}">${l}</button>`).join('')}</div>` : '');

/* ---------- Lưu ---------- */
// Sửa lịch của một người trong một ngày. Có người vừa sửa cùng ngày đó thì tải bản mới rồi làm lại đúng phần này, nên không ai mất phần của mình.
async function savePlan(day, who, change) {
  const id = planId(day, who), put = () => { const old = store.get('plans', id); return store.save('plans', { ...old, id, date: day, memberId: who, slots: change(slotsOf(old)) }); };
  try { await put(); } catch (e) { if (e.name !== 'ConflictError') throw e; await store.refresh(); await put(); }
}
const slotFor = (b, more) => ({ id: b.id, task: b.t.id, from: b.from, to: b.to, ...(b.s ? { sub: b.s.id } : {}), ...more });
const setTime = (b, { from, to }) => quick(() => savePlan(b.day, b.who, (l) => l.map((x) => (x.id === b.id ? { ...x, from, to } : x))));
const addSlot = (day, who, slot) => savePlan(day, who, (l) => [...l.filter((x) => x.id !== slot.id), slot]);
async function dropSlot(b) {
  const slot = slotFor(b); if (await quick(() => savePlan(b.day, b.who, (l) => l.filter((x) => x.id !== b.id)))) toast('Removed from the schedule', () => quick(() => addSlot(b.day, b.who, slot), 'Put back'));
}
// Đang kéo hoặc đang lưu thì màn hình chưa vẽ lại, để khối giờ không nhảy về chỗ cũ rồi mới về chỗ mới.
let setBusy = () => {}, holds = 0;
const hold = () => { if (!holds++) setBusy(true); };
const free = () => { if (!--holds) setBusy(false); };
const LIVE = document.createElement('p'); Object.assign(LIVE, { className: 'sr' }); LIVE.setAttribute('role', 'status'); document.body.append(LIVE);
const tell = (text) => { LIVE.textContent = text; };

// Độ dài đoán sẵn cho một công việc: phần chưa có trong lịch (tối đa 4 giờ), không có thì theo lần xếp gần nhất của việc đó hoặc của lần lặp trước.
function guess(t, s) {
  const { of } = planNow(), l = of.get(t.id) ?? [], rest = s ? 0 : timeOf(t, l).rest; if (rest > 0) return clamp(Math.ceil(rest / STEP) * STEP, STEP, 240);
  const last = l.filter((b) => (b.s?.id ?? '') === (s?.id ?? '')).at(-1) ?? chainOf(t)?.list.map((x) => of.get(x.id)?.at(-1)).find(Boolean); return last ? last.to - last.from : HOUR;
}
// Chỗ trống đầu tiên: từ giờ vào làm, hôm nay thì từ lúc này.
const freeFor = (day, who, len) => freeAt(onDay(day, who), len, Math.max((shiftOn(day) ?? usualShift())[0], day === today() ? momentOf() - moment(day) : 0));

/* ---------- Vẽ ---------- */
let draft = null; // khối đang tạo, chưa lưu: { day, who, from, to, t, s }
const draftBlock = () => `<div class="blk draft ${draft.t ? esc(over(draft.t, draft.s) ? 'done' : draft.t.status) : 'todo'}" id="sc-draft" style="${line(draft.from, draft.to)}"><span class="bk"><b>${draft.t ? esc(nameFor(draft.t, draft.s)) : 'New'}</b><small>${hoursOf(draft.from, draft.to)}</small></span></div>`;
function paintDraft() { byId('sc-draft')?.remove(); if (draft && draft.day === ui.day) byId(`sc-c-${draft.who}`)?.insertAdjacentHTML('beforeend', draftBlock()); }
const lineOf = (el) => { const from = Number(el.style.getPropertyValue('--from')); return { from, to: from + Number(el.style.getPropertyValue('--len')) }; };
const setLine = (el, { from, to }) => { el.style.setProperty('--from', from); el.style.setProperty('--len', to - from); const x = el.querySelector('small'); if (x) x.textContent = hoursOf(from, to); };

// end: lúc dự kiến xong của công việc này (finishOf), chỉ gắn vào khối giờ sau cùng.
function block(b, { now, shift, can }) {
  const { t, s } = b, state = s?.done ? 'done' : t.status, done = over(t, s), at = moment(b.day), gone = at + b.to <= now, live = !done && !gone && at + b.from <= now, end = s ? null : finishOf(t, planNow().of.get(t.id), now), last = end?.id === b.id, extra = b.to - b.from - inside(b.from, b.to, shift);
  const notes = [nameOf(STATUSES, state), s ? `sub task of ${t.title}` : '', extra ? `${spell(extra)} overtime` : '', last ? (end.passed ? 'should be done by now' : 'planned finish') : ''].filter(Boolean), name = nameFor(t, s);
  const marks = `${state === 'blocked' ? icon('alert') : done ? icon('check') : s ? icon('steps') : ''}`, flag = last ? `<i class="fin${end.passed ? ' late' : ''}">${icon(end.passed ? 'alert' : 'flag')}</i>` : '';
  return `<button type="button" class="blk ${esc(state)}${gone || done ? ' past' : ''}${live ? ' live' : ''}${can ? ' can' : ''}${last ? ' last' : ''}${b.to - b.from < 60 ? ' low' : ''}" id="bk-${esc(b.id)}" data-act="plan-edit" data-id="${esc(b.id)}" style="${line(b.from, b.to)};--lane:${b.lane};--of:${b.of}" aria-label="${esc(`${name}, ${hoursOf(b.from, b.to)}, ${notes.join(', ')}`)}"${can ? ' aria-describedby="sc-keys"' : ''} title="${esc(`${name}\n${hoursOf(b.from, b.to)} (${spell(b.to - b.from)})\n${notes.map((x) => x[0].toUpperCase() + x.slice(1)).join('\n')}`)}"><span class="bk"><b>${marks}${esc(name)}</b><small>${hoursOf(b.from, b.to)}</small></span>${flag}${can ? '<u data-edge="from"></u><u data-edge="to"></u>' : ''}</button>`;
}
// Người này lúc này đang bận tới mấy giờ, để biết khi nào hỏi được. Ngày khác thì từ mấy giờ tới mấy giờ.
function status(list, day, now) {
  if (!list.length) return ['', 'Nothing planned'];
  if (day !== today()) return ['', hoursOf(list[0].from, Math.max(...list.map((b) => b.to)))];
  const at = now - moment(day), open = list.filter((b) => !over(b.t, b.s)); let until = 0;
  for (const b of open) if (b.from <= Math.max(at, until) && b.to > at) until = Math.max(until, b.to);
  if (until) return ['busy', `Busy until ${clock(until)}`]; const next = open.find((b) => b.from > at); return ['free', next ? `Free until ${clock(next.from)}` : 'Nothing more planned'];
}
const zone = (from, to, say, at) => (to > from ? `<div class="sc-off" style="${line(from, to)}"><span style="--from:${at - from}">${say}</span></div>` : '');
// Ngày gần nhất trước đó có lịch của người này, với những việc bây giờ vẫn còn làm được.
function lastPlan(who, day) {
  const from = addDays(day, -14), l = planNow().list.filter((b) => b.who === who && b.day < day && b.day >= from && !over(b.t, b.s) && (b.s ? b.s.memberId : b.t.memberId) === who), d = l.at(-1)?.day; return d ? l.filter((b) => b.day === d) : [];
}
const hides = (hour, at) => Math.abs(hour - at) < 15; // số giờ nằm dưới nhãn giờ hiện tại thì ẩn đi
// members: những người được hiện, theo thứ tự cột.
export function scheduleView(day, members) {
  const { now } = planNow(), shift = shiftOn(day), usual = usualShift(), is = day === today(), at = now - moment(day), one = members.length === 1, start = (shift ?? usual)[0];
  const cols = members.map((m) => { const list = onDay(day, m.id), sum = daySum(list, shift), can = canPlan(m.id); return { m, list, sum, can, say: status(list, day, now) }; }), name = (m) => (m.id === store.me ? 'you' : called(m));
  const top = ({ m, sum, can, say }) => `<div class="sc-who"><button type="button" class="name" id="sc-w-${esc(m.id)}" data-act="focus" data-id="${esc(m.id)}" title="${esc(ui.member === m.id ? 'Show everyone' : `Show only ${m.name}`)}">${avatar(m, true)}<span>${esc(nick(m))}</span></button>${can ? `<button type="button" class="plus" id="sc-n-${esc(m.id)}" data-act="plan-new" data-id="${esc(m.id)}" aria-haspopup="dialog" aria-label="Plan time for ${esc(name(m))}" title="Plan time for ${esc(name(m))}">${icon('plus')}</button>` : ''}<p class="sc-sum">${sum.on ? `<b>${hrs(sum.on)} h</b>` : ''}${sum.over ? `<span>${sum.on ? '+ ' : ''}${hrs(sum.over)} h overtime</span>` : ''}</p><p class="sc-say ${say[0]}">${say[1]}</p></div>`;
  const empty = ({ m, list, can }) => { if (!can || list.length || !(one || m.id === store.me)) return ''; const old = lastPlan(m.id, day); return `<div class="sc-empty" style="--from:${start + HOUR}"><p><span class="mouse">Drag a task here, or click a time</span><span class="touch">Tap a time to plan a task</span></p>${old.length ? `<button type="button" id="sc-copy" data-act="plan-copy" data-id="${esc(m.id)}">${icon('repeat')}Copy the plan of ${weekday(old[0].day)}, ${dm(old[0].day)}</button>` : ''}</div>`; };
  const col = (c) => `<div class="sc-col${c.can ? ' can' : ''}" id="sc-c-${esc(c.m.id)}" data-who="${esc(c.m.id)}" role="group" aria-label="${esc(c.m.name)}, ${c.sum.all ? `${spell(c.sum.all)} planned` : 'nothing planned'}">${empty(c)}${lanes(c.list, LEAST).map((b) => block(b, { now, shift, can: c.can })).join('')}${draft?.day === day && draft.who === c.m.id ? draftBlock() : ''}</div>`;
  return `<section class="sched${one ? ' solo' : ''}" aria-labelledby="sc-h" data-day="${day}" style="--n:${members.length}"><div class="sc-top"><h3 id="sc-h">Schedule</h3><p>${shift ? `Working hours ${hoursOf(...shift)}` : 'Day off'}</p><p class="sc-key" aria-hidden="true">${STATUSES.map(([k, l]) => `<span class="k ${k}">${l}</span>`).join('')}<span class="k extra">Overtime</span></p></div>
    <div class="sc-box" id="sched" data-keep="sched" data-start="${start}"><div class="sc-in"><div class="sc-head"><span></span>${cols.map(top).join('')}</div>
    <div class="sc-body" id="sc-body"${is ? ` style="--now:${at}"` : ''}><div class="sc-axis" aria-hidden="true">${Array.from({ length: 23 }, (_, i) => (i + 1) * HOUR).map((n) => `<span data-h="${n}" style="--from:${n}"${is && hides(n, at) ? ' hidden' : ''}>${clock(n)}</span>`).join('')}${is ? `<b class="sc-at" style="--from:${at}">${clock(at)}</b>` : ''}</div>
    ${shift ? zone(0, shift[0], 'Overtime', shift[0] - 30) + zone(shift[1], DAY, 'Overtime', shift[1]) : zone(0, DAY, 'Day off, all hours are overtime', usual[0] - 30)}${cols.map(col).join('')}${is ? `<i class="sc-now" style="--from:${at}"></i>` : ''}</div></div></div>
    <p class="sr" id="sc-keys">Press Enter to change the time. Use the up and down arrow keys to move it, Shift with the arrow keys to change the length, and Delete to remove it.</p></section>`;
}

/* ---------- Những việc dự kiến xong trong ngày, theo giờ: nhìn vào là biết lúc nào nên hỏi ai ---------- */
const FEW = 5; let allEnds = false; export const moreEnds = () => { allEnds = !allEnds; };
const until = (at, now) => (at > now ? `in ${spell(at - now)}` : 'now');
export function endsPanel(day, member) {
  const { now, of } = planNow(), list = [];
  for (const l of of.values()) {
    const { t } = l[0], last = l.reduce((m, b) => (moment(b.day, b.to) > moment(m.day, m.to) ? b : m)); if (last.day !== day || (member && t.memberId !== member)) continue;
    const end = t.status === 'done' ? null : finishOf(t, l, now); if (end || t.status === 'done') list.push({ t, at: last.to, passed: end?.passed, done: !end });
  }
  if (!list.length) return ''; list.sort((a, b) => a.at - b.at || a.t.title.localeCompare(b.t.title, 'vi'));
  const row = ({ t, at, passed, done }) => `<li class="${done ? 'did' : passed ? 'past' : ''}"><time>${clock(at)}</time>${avatar(store.get('members', t.memberId), true)}<button class="link" data-act="task" data-id="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button><small>${done ? `${icon('check')}Done` : passed ? `${icon('alert')}Should be done by now` : day === today() ? `<span data-in="${moment(day, at)}">${until(moment(day, at), now)}</span>` : ''}</small></li>`;
  const shown = allEnds || list.length <= FEW + 1 ? list : list.slice(0, FEW);
  return `<section class="panel ends"><h3>${icon('flag')}Planned to finish ${day === today() ? 'today' : `on ${weekday(day)}, ${dm(day)}`}<span>${list.length}</span></h3><ul>${shown.map(row).join('')}</ul>${list.length > FEW + 1 ? `<button type="button" class="link" id="ends-more" data-act="ends-more" aria-expanded="${allEnds}">${allEnds ? 'Show fewer' : `Show ${list.length - FEW} more`}</button>` : ''}</section>`;
}

/* ---------- Trên hàng của công việc trong danh sách: giờ đã xếp, hoặc nút Plan ---------- */
const ownerOf = (t, s) => (s ? s.memberId : t.memberId);
export function planChip(t, day, s, small) {
  const who = ownerOf(t, s), can = canPlan(who) && !!store.get('members', who) && !over(t, s); if (!hasPlans()) return '';
  const l = (planNow().of.get(t.id) ?? []).filter((b) => b.day === day && b.who === who && (!s || b.s?.id === s.id)), key = `pl-${esc(t.id)}${s ? `-${esc(s.id)}` : ''}`;
  if (!l.length) return can ? `<button type="button" class="slotchip none" id="${key}" data-act="plan-task" data-id="${esc(t.id)}" data-n="${esc(s?.id)}" aria-haspopup="dialog" aria-label="Plan time for ${esc(nameFor(t, s))}" title="Plan time for this ${s ? 'sub task' : 'task'}">${icon('clock')}${small ? '' : 'Plan'}</button>` : '';
  const all = l.map((b) => hoursOf(b.from, b.to)).join(', '); return `<button type="button" class="slotchip" id="${key}" data-act="plan-edit" data-id="${esc(l[0].id)}" aria-haspopup="dialog" aria-label="Planned ${all}" title="Planned ${all}">${icon('clock')}${small ? clock(l[0].from) : hoursOf(l[0].from, l[0].to)}${l.length > 1 && !small ? ` <small>+${l.length - 1}</small>` : ''}</button>`;
}
// Hàng nào kéo vào lịch được thì mang theo mã công việc, việc nhỏ và người làm.
export const dragData = (t, s) => (paneNow() === 'both' && canPlan(ownerOf(t, s)) && store.get('members', ownerOf(t, s)) && !over(t, s) ? ` data-drag="${esc(t.id)}"${s ? ` data-sub="${esc(s.id)}"` : ''}` : '');

/* ---------- Khung chọn giờ ---------- */
// a: { day, who, from, to, id, t, s }. Có id: sửa khối đã có, đổi tới đâu lưu tới đó. Có t mà không có id: thêm giờ cho một công việc. Không có t: chọn giờ trước, chọn công việc sau.
let closed = 0; // vừa đóng khung này bằng cú bấm nào thì cú bấm đó không mở khung mới
const forget = () => { draft = null; byId('sc-draft')?.remove(); };
const dayRows = (day) => { const first = addDays(today(), -7), l = Array.from({ length: 36 }, (_, i) => addDays(first, i)); if (!l.includes(day)) l.push(day); return l.sort().map((d) => [d, `${spoken(d)}${shiftOn(d) ? '' : ' (day off)'}`]); };
const starts = Array.from({ length: DAY / STEP }, (_, i) => [i * STEP, clock(i * STEP)]);
const openTasks = (who) => store.all('tasks').filter((t) => t.status !== 'done').flatMap((t) => [...(t.memberId === who ? [{ t }] : []), ...subsOf(t).filter((s) => !s.done && s.memberId === who && t.memberId !== who).map((s) => ({ t, s }))]);
function openSlot(a, spot) {
  closeFloat(); const box = document.createElement('div'), m = store.get('members', a.who), edit = !!a.id, pick = !a.t, { of } = planNow(), mine = a.who === store.me;
  Object.assign(box, { className: `float slotter${pick ? ' pick' : ''}`, hidden: true }); box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'sl-h');
  const rest = a.t && !a.s ? timeOf(a.t, of.get(a.t.id)).rest : 0, lens = [...LENS, ...(!edit && rest > 0 && rest <= 600 && !LENS.some(([n]) => n === rest) ? [[rest, `All ${spell(rest)} left`]] : [])];
  box.innerHTML = `<h3 id="sl-h">${pick ? `Plan time for ${esc(mine ? 'yourself' : called(m))}` : esc(nameFor(a.t, a.s))}</h3>${pick ? '' : `<p class="facts"><span class="fact">${avatar(m, true)}${esc(called(m))}</span>${a.s ? `<span class="fact">${icon('steps')}Sub task of ${esc(a.t.title)}</span>` : `<span class="fact${isLate(a.t) ? ' late' : ''}">${icon('calendar')}Due ${dm(a.t.end)}</span>`}</p>`}
    <div class="sl-when">${[['day', 'Day'], ['from', 'Start'], ['to', 'End']].map(([k, l]) => `<label><span>${l}</span><select id="sl-${k}"></select></label>`).join('')}</div>
    <div class="lens" role="group" aria-label="Length">${lens.map(([n, l]) => `<button type="button" data-len="${n}">${l}</button>`).join('')}</div><div class="sl-note" role="status"></div>
    ${pick ? `<label class="sl-find">${icon('search')}<input id="sl-q" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="${canCreate() ? 'Find a task, or type a new one' : 'Find a task'}" role="combobox" aria-label="Task" aria-expanded="true" aria-controls="sl-list" aria-autocomplete="list"></label><ul id="sl-list" class="names" role="listbox" aria-label="Tasks"></ul>` : ''}<p class="err" role="alert"></p>
    ${pick ? '' : `<div class="acts">${edit ? `<button type="button" class="danger" data-do="drop">${icon('bin')}Remove</button>` : ''}<button type="button" data-do="task">Open task</button>${edit ? (canUpdate(a.t) ? '<button type="button" data-do="update">Add update</button>' : '') : '<button type="button" class="primary" data-do="add">Add to schedule</button>'}</div>`}`;
  const at = (k) => box.querySelector(`#sl-${k}`), err = box.querySelector('.err'), here = () => (a.id ? byId(`bk-${a.id}`) : byId('sc-draft'));
  const note = () => {
    const now = planNow().now, extra = a.to - a.from - inside(a.from, a.to, shiftOn(a.day)), hit = onDay(a.day, a.who, a.id).filter((b) => b.from < a.to && b.to > a.from), out = [];
    if (extra) out.push(['t-butter', 'clock', extra === a.to - a.from ? 'All of it is overtime' : `${spell(extra)} of it is overtime`]);
    if (hit.length) out.push(['t-peach', 'alert', `Same time as ${hit.length > 1 ? `${hit.length} other tasks` : `“${esc(nameFor(hit[0].t, hit[0].s))}”`}`]);
    if (a.t && !a.s && a.t.status !== 'done') { // tính như thể khối này đã lưu
      const l = [...(planNow().of.get(a.t.id) ?? []).filter((b) => b.id !== a.id), { id: '', day: a.day, who: a.who, from: a.from, to: a.to, past: clamp(now - moment(a.day, a.from), 0, a.to - a.from), ahead: clamp(moment(a.day, a.to) - now, 0, a.to - a.from) }], x = timeOf(a.t, l), end = finishOf(a.t, l, now);
      out.push(end ? ['', 'flag', end.passed ? 'This time has passed and the task is not done' : `Planned finish: ${spoken(end.day)} at ${clock(end.at)}`] : ['', 'flag', `${spell(x.rest)} of ${spell(x.total)} still to plan`]);
    }
    box.querySelector('.sl-note').innerHTML = out.map(([tone, ic, text]) => `<p class="${tone}">${icon(ic)}<span>${text}</span></p>`).join('');
  };
  const paint = () => {
    at('day').innerHTML = options(dayRows(a.day), a.day); at('from').innerHTML = options(a.from % STEP ? [[a.from, clock(a.from)], ...starts] : starts, a.from);
    const ends = Array.from({ length: Math.floor((DAY - a.from) / STEP) }, (_, i) => a.from + (i + 1) * STEP); if (!ends.includes(a.to)) ends.unshift(a.to);
    at('to').innerHTML = options(ends.map((n) => [n, `${clock(n)} (${spell(n - a.from)})`]), a.to);
    box.querySelectorAll('[data-len]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.len) === a.to - a.from)); note(); replace();
  };
  // Đổi giờ: khối trên lịch dời ngay, rồi mới lưu. Bấm nhanh nhiều lần thì lưu lần lượt.
  let queue = Promise.resolve(); const change = (next) => {
    Object.assign(a, next); if (!edit) { draft = a; paintDraft(); show(a); } else { const b = { id: a.id, day: a.day, who: a.who }, time = { from: a.from, to: a.to }, el = here(); if (el) setLine(el, time); hold(); queue = queue.then(() => setTime(b, time)).finally(free); }
    paint();
  };
  const move = async (day) => { // dời sang ngày khác: thêm ở ngày mới trước, rồi mới bỏ ở ngày cũ, nên mất mạng giữa chừng cũng không mất khối giờ
    const b = { ...a, day: a.day }, slot = slotFor(a); closeFloat(); await queue;
    await quick(async () => { await addSlot(day, a.who, slot); await savePlan(b.day, a.who, (l) => l.filter((x) => x.id !== a.id)); }, `Moved to ${spoken(day)}, ${hoursOf(a.from, a.to)}`);
  };
  const add = async (x, made) => { // x: { t, s }
    const id = newId('b'), { day, who, from, to } = a; err.textContent = '';
    try { await addSlot(day, who, { id, task: x.t, from, to, ...(x.s ? { sub: x.s } : {}) }); } catch (e) { err.textContent = message(e); return; }
    closeFloat(); toast(`${made ? 'Task created. ' : ''}Planned for ${day === ui.day ? '' : `${spoken(day)}, `}${hoursOf(from, to)}`); const el = byId(`bk-${id}`); if (el) { show(a, false); flash(el); el.focus({ preventScroll: true }); }
  };
  at('day').onchange = (e) => { if (edit) move(e.target.value); else { a.day = e.target.value; paintDraft(); paint(); at('day').focus(); } };
  at('from').onchange = (e) => { change(place(Number(e.target.value), a.to - a.from)); };
  at('to').onchange = (e) => { change({ to: Number(e.target.value) }); };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; if (b.dataset.len) { change(place(a.from, Number(b.dataset.len))); return; }
    ({ drop: () => { closeFloat(); queue.then(() => dropSlot(a)); }, task: () => { closeFloat(); editTask(a.t.id); }, update: () => { closeFloat(); dailyUpdate(a.t.id, { day: a.day > today() ? today() : a.day }); }, add: () => { b.disabled = true; add({ t: a.t.id, s: a.s?.id }).finally(() => { b.disabled = false; }); } })[b.dataset.do]?.();
  });
  if (pick) chooser(box, a, add, err);
  document.body.append(box); if (!edit) { draft = a; paintDraft(); show(a); } paint();
  float(spot ?? here, box, { aside: !spot, back: () => (spot?.() ?? here() ?? byId(`sc-n-${a.who}`))?.focus({ preventScroll: true }), onClose: () => { box.remove(); closed = 1; setTimeout(() => { closed = 0; }); forget(); } });
  (pick && matchMedia('(pointer:fine)').matches ? at('q') : at('from')).focus({ preventScroll: true });
}
// Danh sách công việc để đặt vào khoảng giờ vừa chọn: việc chưa có giờ trong ngày đứng trước, rồi tới hạn gần nhất. Gõ tên chưa có thì tạo việc mới.
function chooser(box, a, add, err) {
  const input = box.querySelector('#sl-q'), ul = box.querySelector('#sl-list'); let rows = [], at = 0;
  const mark = (i) => { at = i; [...ul.children].forEach((li, n) => li.setAttribute('aria-selected', n === i)); const li = ul.children[i]; if (li?.id) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant'); };
  const draw = () => {
    const text = input.value.trim(), q = plain(text), { of } = planNow(), used = ({ t, s }) => (of.get(t.id) ?? []).some((b) => b.day === a.day && b.who === a.who && (!s || b.s?.id === s.id)), late = ({ t, s }) => (s?.end || t.end) < today();
    const found = openTasks(a.who).filter(({ t, s }) => !q || plain(`${s?.title ?? ''} ${t.title}`).includes(q)).map((x) => ({ ...x, used: used(x) })).sort((x, y) => x.used - y.used || (x.t.start > a.day) - (y.t.start > a.day) || ((x.s?.end || x.t.end) < (y.s?.end || y.t.end) ? -1 : 1));
    rows = [...found, ...(text && canCreate() ? [{ title: text }] : [])];
    ul.innerHTML = rows.map((x, i) => `<li role="option" id="sl-o-${i}" data-i="${i}">${x.title ? `${icon('plus')}<span>New task “${esc(x.title)}”<small>${esc(called(store.get('members', a.who)))}, due ${dm(a.day < today() ? today() : a.day)}</small></span>` : `<i class="${esc(x.t.status)}"></i><span>${marked(nameFor(x.t, x.s), q)}<small>${x.s ? `Sub task of ${esc(x.t.title)}. ` : ''}<span class="${late(x) ? 'late' : ''}">Due ${dm(x.s?.end || x.t.end)}</span>${x.used ? ', already planned this day' : ''}</small></span>`}</li>`).join('') || `<li class="none" role="presentation">${canCreate() ? 'No open tasks. Type a name to add one.' : 'No open tasks.'}</li>`;
    mark(rows.length ? 0 : -1); replace();
  };
  let busy = false; const take = async (i) => {
    const x = rows[i]; if (!x || busy) return; busy = true;
    try { if (x.title) { const due = a.day < today() ? today() : a.day; await add({ t: await createTask({ title: x.title, memberId: a.who, start: a.day, end: due, priority: 'normal', important: 'low', note: '', links: [] }) }, true); } else await add({ t: x.t.id, s: x.s?.id }); } catch (e) { err.textContent = message(e); } finally { busy = false; }
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { const n = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (n && rows.length) { e.preventDefault(); mark((at + n + rows.length) % rows.length); } else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); take(at); } });
  ul.addEventListener('pointerdown', (e) => { if (matchMedia('(pointer:fine)').matches) e.preventDefault(); });
  ul.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) take(Number(li.dataset.i)); });
  draw();
}

/* ---------- Các nút ---------- */
// Cuộn lịch vừa đủ để thấy khối giờ này. Không có from thì chỉ cuộn ngang tới cột của người đó.
function show({ who, from, to }, smooth = true) {
  const box = byId('sched'), body = byId('sc-body'), col = byId(`sc-c-${who}`); if (!box || !col) return;
  const px = body.offsetHeight / DAY, room = box.clientHeight - body.offsetTop, y = from * px, z = to * px, axis = body.firstElementChild.offsetWidth, x = col.offsetLeft - axis, go = {};
  if (y < box.scrollTop + 8 || z - y > room) go.top = Math.max(0, y - 24); else if (z > box.scrollTop + room - 8) go.top = z - room + 24;
  if (x < box.scrollLeft || x + col.offsetWidth > box.scrollLeft + box.clientWidth - axis) go.left = x;
  if ('top' in go || 'left' in go) box.scrollTo({ top: box.scrollTop, left: box.scrollLeft, ...go, behavior: smooth && !calm() ? 'smooth' : 'instant' });
}
export function editSlot(id, button) {
  const b = find(id); if (!b) return; if (!canPlan(b.who)) { editTask(b.t.id); return; }
  if (floating(document.querySelector('.slotter')) && byId('sl-h').dataset.id === id) { closeFloat(); return; }
  const chip = button?.matches('.slotchip') ? button.id : ''; openSlot({ day: b.day, who: b.who, from: b.from, to: b.to, id, t: b.t, s: b.s }, chip ? () => byId(chip) : null); byId('sl-h').dataset.id = id; if (chip) show(b);
}
export function planTask(id, sub, button) {
  const t = store.get('tasks', id), s = sub ? subsOf(t).find((x) => x.id === sub) : null, who = t && ownerOf(t, s); if (!t || !canPlan(who)) return;
  const len = guess(t, s), day = ui.day, chip = button?.id; openSlot({ day, who, ...place(freeFor(day, who, len), len), t, s }, chip ? () => byId(chip) : null);
}
export const newSlot = (who) => { if (canPlan(who)) openSlot({ day: ui.day, who, ...place(freeFor(ui.day, who, HOUR), HOUR) }); };
export async function copyPlan(who) {
  const day = ui.day, old = lastPlan(who, day); if (!old.length) return; const add = old.map((b) => slotFor(b, { id: newId('b') })), ids = new Set(add.map((x) => x.id));
  if (await quick(() => savePlan(day, who, (l) => [...l, ...add]))) toast(`Copied ${add.length} planned time${add.length === 1 ? '' : 's'}`, () => quick(() => savePlan(day, who, (l) => l.filter((x) => !ids.has(x.id))), 'Undone'));
}
// Mở một khối giờ từ nơi khác (form công việc, Report): cuộn tới rồi nháy viền.
export function showSlot(id) { const b = find(id), el = byId(`bk-${id}`); if (!b || !el) return; show(b, false); flash(el); el.focus({ preventScroll: true }); }

/* ---------- Kéo thả và bàn phím ---------- */
const minuteAt = (y) => { const r = byId('sc-body').getBoundingClientRect(); return ((y - r.top) / r.height) * DAY; };
// Vòng lặp khi đang kéo: gần mép trên hoặc mép dưới thì lịch tự cuộn. step(x, y) được gọi ở mỗi khung hình.
function follow(e, step, end) {
  const box = byId('sched'); let x = e.clientX, y = e.clientY, last = performance.now(), frame = 0, part = 0;
  const run = (now) => {
    const r = box.getBoundingClientRect(), px = (700 * Math.min(50, now - last)) / 1000; last = now;
    if (x > r.left - 40 && x < r.right + 40) { part += pull(y, r.top + byId('sc-body').offsetTop, r.bottom, 48) * px; const n = Math.trunc(part); part -= n; if (n) box.scrollTop += n; }
    step(x, y); frame = requestAnimationFrame(run);
  };
  frame = requestAnimationFrame(run); getSelection()?.removeAllRanges(); document.documentElement.classList.add('dragging');
  return { to(a, b) { x = a; y = b; }, end(keep) { cancelAnimationFrame(frame); if (keep) step(x, y); document.documentElement.classList.remove('dragging'); end(keep, x, y); } };
}
// Dời cả khối, hoặc kéo một mép để đổi giờ bắt đầu hay kết thúc.
function moveBlock(e, el) {
  const b = { ...find(el.dataset.id), ...lineOf(el) }, edge = e.target.closest('[data-edge]')?.dataset.edge, grab = minuteAt(e.clientY) - b[edge ?? 'from']; let cur = { from: b.from, to: b.to };
  hold(); el.classList.add('held', ...(edge ? ['sized'] : []));
  return follow(e, (_, y) => { const at = minuteAt(y) - grab, next = edge ? stretch(b, edge, at) : place(at, b.to - b.from); if (next.from !== cur.from || next.to !== cur.to) { cur = next; setLine(el, cur); } },
    async (keep) => { el.classList.remove('held', 'sized'); try { if (!keep) setLine(el, b); else if (cur.from !== b.from || cur.to !== b.to) await setTime(b, cur); } finally { free(); } });
}
// Kéo trên khoảng trống để tạo một khối mới. Thả ra thì chọn công việc.
function drawBlock(e, col) {
  const first = clamp(Math.floor(minuteAt(e.clientY) / STEP) * STEP, 0, DAY - STEP), who = col.dataset.who; draft = { day: ui.day, who, from: first, to: first + STEP }; hold(); paintDraft();
  return follow(e, (_, y) => { const m = minuteAt(y), next = m >= first ? { from: first, to: clamp(Math.ceil(m / STEP) * STEP, first + STEP, DAY) } : { from: clamp(Math.floor(m / STEP) * STEP, 0, first), to: first + STEP }; if (next.from !== draft.from || next.to !== draft.to) { Object.assign(draft, next); setLine(byId('sc-draft'), next); } },
    (keep) => { const a = draft; forget(); free(); if (keep) openSlot(a); });
}
// Kéo một công việc từ danh sách vào lịch. Khối luôn nằm ở cột của người làm việc đó, dù con trỏ đang ở cột nào.
function carry(e, row) {
  const t = store.get('tasks', row.dataset.drag), s = row.dataset.sub ? subsOf(t).find((x) => x.id === row.dataset.sub) : null, who = ownerOf(t, s), col = byId(`sc-c-${who}`), box = byId('sched'), len = guess(t, s), sched = box.closest('.sched'); let inside = false;
  const g = document.createElement('div'); g.className = `ghost carry ${t.status}`; g.inert = true; g.innerHTML = `<b>${esc(nameFor(t, s))}</b><small>Drop it on the schedule</small>`; document.body.append(g);
  hold(); row.classList.add('taken'); sched.classList.add('aim'); col.classList.add('over'); show({ who });
  return follow(e, (x, y) => {
    const r = box.getBoundingClientRect(), now = x >= r.left && x <= r.right && y >= r.top + byId('sc-body').offsetTop && y <= r.bottom;
    if (now) { const next = place(minuteAt(y) - 8, len); if (!inside || next.from !== draft.from) { draft = { day: ui.day, who, t, s, ...next }; if (inside) setLine(byId('sc-draft'), next); else paintDraft(); g.lastElementChild.textContent = hoursOf(next.from, next.to); } } else if (inside) { forget(); g.lastElementChild.textContent = 'Drop it on the schedule'; }
    inside = now; g.classList.toggle('in', inside); g.style.transform = `translate(${x + 14}px,${y + 12}px)`;
  }, async (keep) => {
    const a = keep && inside ? draft : null, to = a && byId('sc-draft').getBoundingClientRect(), from = g.getBoundingClientRect(), id = newId('b');
    row.classList.remove('taken'); sched.classList.remove('aim'); col.classList.remove('over');
    if (a && !calm()) await g.animate([{ transform: `translate(${from.left}px,${from.top}px)`, opacity: 1 }, { transform: `translate(${to.left}px,${to.top}px)`, opacity: 0 }], { duration: 180, easing: EASE, fill: 'forwards' }).finished.catch(() => {});
    g.remove();
    try { if (a && await quick(() => addSlot(a.day, who, { id, task: t.id, from: a.from, to: a.to, ...(s ? { sub: s.id } : {}) }))) toast(`Planned for ${hoursOf(a.from, a.to)}`, () => quick(() => savePlan(a.day, who, (l) => l.filter((x) => x.id !== id)), 'Undone')); } finally { forget(); free(); if (a) setTimeout(() => byId(`bk-${id}`)?.focus({ preventScroll: true })); }
  });
}
// Phím mũi tên: dời từng 15 phút, giữ Shift thì đổi độ dài. Dừng tay một chút mới lưu.
let nudged = null;
function flush() { if (!nudged) return; const { b, cur, timer } = nudged; clearTimeout(timer); nudged = null; setTime(b, cur).finally(free); }
function keys(e) {
  const el = e.target.closest('.blk.can'), n = { ArrowUp: -STEP, ArrowDown: STEP }[e.key], b = el && !e.ctrlKey && !e.metaKey && !e.altKey ? find(el.dataset.id) : null; if (!b) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (nudged) { clearTimeout(nudged.timer); nudged = null; free(); } const next = [...el.parentElement.querySelectorAll('.blk')].find((x) => x !== el)?.id ?? `sc-n-${b.who}`; dropSlot(b).then(() => byId(next)?.focus({ preventScroll: true })); return; }
  if (!n) return; e.preventDefault(); const was = lineOf(el), cur = e.shiftKey ? stretch(was, 'to', was.to + n) : place(was.from + n, was.to - was.from);
  if (!nudged) hold(); else clearTimeout(nudged.timer); setLine(el, cur); show({ who: b.who, ...cur }); tell(hoursOf(cur.from, cur.to)); nudged = { b, cur, timer: setTimeout(flush, 600) };
}
export function bindSchedule(root, busy) {
  const box = root.querySelector('#sched'); let skip = false; setBusy = busy; crossed = edges();
  root.addEventListener('pointerdown', (e) => {
    skip = !!closed; if (e.button || e.pointerType === 'touch') return; flush();
    const blk = e.target.closest('.blk.can'), col = e.target.closest('.sc-col.can'), row = e.target.closest('[data-drag]');
    if (blk) session(e, () => moveBlock(e, blk)); else if (col && !e.target.closest('button,.blk')) { e.preventDefault(); session(e, () => drawBlock(e, col)); } else if (row && box && !e.target.closest('a,select,input,label,.said,.subs,.plus')) session(e, () => carry(e, row));
  });
  if (!box) return;
  // Bấm vào khoảng trống: khối một giờ, bắt đầu từ nửa giờ gần nhất phía trên.
  box.addEventListener('click', (e) => { const col = e.target.closest('.sc-col.can'); if (!col || skip || e.target.closest('button,.blk')) return; openSlot({ day: ui.day, who: col.dataset.who, ...place(Math.floor(minuteAt(e.clientY) / 30) * 30, HOUR) }); });
  box.addEventListener('keydown', keys); box.addEventListener('focusout', flush);
  // Mở lịch ở nửa giờ trước giờ vào làm. Nếu lúc này nằm ngoài phần đang thấy thì cuộn tới lúc này.
  const px = byId('sc-body').offsetHeight / DAY, room = (box.clientHeight - byId('sc-body').offsetTop) / px, seen = [...box.querySelectorAll('.blk')].map((x) => Number(x.style.getPropertyValue('--from'))), at = ui.day === today() ? momentOf() - moment(ui.day) : null; let from = Math.min(Number(box.dataset.start), ...seen.filter((n) => n >= 300)) - 30;
  if (at !== null && (at > from + room - 60 || at < from)) from = at - room / 2; box.scrollTop = Math.max(0, from * px);
}
// Sau mỗi lần vẽ lại, khối giờ vừa được dời thì trượt từ chỗ cũ, khối mới thì hiện dần.
export function rememberSchedule(root) {
  const day = root.querySelector('.sched')?.dataset.day, old = new Map([...root.querySelectorAll('.blk[id^=bk-]')].map((x) => [x.id, x.getBoundingClientRect()]));
  return (next) => {
    if (calm() || !day || next.querySelector('.sched')?.dataset.day !== day) return;
    for (const x of next.querySelectorAll('.blk[id^=bk-]')) {
      const a = old.get(x.id), z = x.getBoundingClientRect();
      if (!a) x.animate([{ opacity: 0, scale: .94 }, { opacity: 1, scale: 1 }], { duration: 220, easing: EASE }); else if (Math.abs(a.left - z.left) > 1 || Math.abs(a.top - z.top) > 1) x.animate([{ translate: `${a.left - z.left}px ${a.top - z.top}px` }, { translate: '0 0' }], { duration: 240, easing: EASE });
    }
  };
}

/* ---------- Đồng hồ ---------- */
// Vạch giờ hiện tại nhích theo từng phút. Trả về true khi có khối giờ vừa bắt đầu hoặc vừa kết thúc, lúc đó mới cần vẽ lại màn hình.
const edges = () => { const at = momentOf() - moment(today()); return planNow().list.reduce((n, b) => n + (b.day === today() ? (b.from <= at) + (b.to <= at) : 0), 0); };
let crossed = 0;
export function moveNow() {
  const now = momentOf(), at = now - moment(today()); if (ui.day === today()) { byId('sc-body')?.style.setProperty('--now', at); document.querySelectorAll('.sc-now,.sc-at').forEach((x) => { x.style.setProperty('--from', at); if (x.matches('b')) x.textContent = clock(at); }); document.querySelectorAll('.sc-axis [data-h]').forEach((x) => { x.hidden = hides(Number(x.dataset.h), at); }); document.querySelectorAll('[data-in]').forEach((x) => { x.textContent = until(Number(x.dataset.in), now); }); }
  const n = edges(), due = n !== crossed; crossed = n; return due;
}

/* ---------- Trong form công việc: đã xếp giờ nào, dự kiến xong lúc nào ---------- */
const PAST = 3;
function planField(t) {
  const { now, of } = planNow(), l = of.get(t.id) ?? [], x = timeOf(t, l), end = finishOf(t, l, now), can = canPlan(t.memberId) && !!store.get('members', t.memberId) && t.status !== 'done'; if (!l.length && !can) return '';
  const old = l.filter((b) => moment(b.day, b.to) <= now), few = [...old.slice(-PAST), ...l.filter((b) => !old.includes(b))], cut = l.length - few.length;
  const say = t.status === 'done' ? (x.past ? `Took ${spell(x.past)}` : '') : !l.length ? 'No time planned yet' : end ? (end.passed ? `Should be done since ${spoken(end.day)} at ${clock(end.at)}` : `Planned finish: ${spoken(end.day)} at ${clock(end.at)}`) : `${spell(x.past + x.ahead)} planned, ${spell(x.rest)} still to plan`;
  return `<div class="fld planned"><span class="lab">Planned time</span><div class="fixed${end?.passed ? ' passed' : ''}"><p>${icon(end?.passed ? 'alert' : 'flag')}<span>${say}</span></p>${can ? '<button type="button" data-plan-new>Plan time</button>' : ''}</div>${l.length ? `<ul>${cut ? `<li>${cut} earlier</li>` : ''}${few.map((b) => `<li><button type="button" data-plan="${esc(b.id)}" class="${moment(b.day, b.to) <= now ? 'was' : ''}" title="Open this day in the schedule"><b>${weekday(b.day)}, ${dm(b.day)}</b> ${hoursOf(b.from, b.to)}${b.who === t.memberId ? '' : `<span class="fa">${avatar(store.get('members', b.who), true)}<span class="sr">${esc(store.get('members', b.who)?.name ?? '')}</span></span>`}</button></li>`).join('')}</ul>` : ''}</div>`;
}
planner.field = planField;
