// Tab Report: chỉ dùng biểu đồ, liếc qua là biết dự án tới đâu, ai nhiều việc, ai rảnh và cần nhắc ai.
import { esc, today, addDays, diffDays, dm, dmy, dates, weekday, weekNo, monday, clamp } from '../util.js';
import { store } from '../store.js';
import { holidays, holidayOn } from '../holidays.js';
import { hasPlans } from '../access.js';
import { planNow, shiftOn, workHours } from '../hours.js';
import { clock, hrs, spell, timeOf, finishOf, workload, planned } from '../plan.js';
import { spoken } from '../pickers.js';
import { STATUSES, nameOf } from '../model.js';
import { avatar, pill, plus, tagPill } from '../ui.js';
import { icon } from '../icons.js';
import { curve, split, load, busy, deadlines, habit, expand, isOpen, track } from '../stats.js';
import { tagsOf, hasTag, tagStats, tagKey, tagTone } from '../tags.js';
import { head, peopleGroup, tagGroup, chosen, ofPerson, tagNow, short, ui, isBrief } from './tasks.js';

const ORDER = ['done', 'doing', 'blocked', 'todo'], count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const names = (list, max = 3) => (list.length > max ? `${list.slice(0, max - 1).join(', ')} and ${list.length - max + 1} more` : list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? '');
// Dòng đầu của chú thích là số chính, các dòng sau là chi tiết.
const tip = (...lines) => ` data-tip="${esc(lines.filter(Boolean).join('\n'))}"`;
const panel = (name, title, say, body) => `<section class="chart c-${name}"><h3>${title}</h3>${say ? `<p class="say">${say}</p>` : ''}${body}</section>`;
// Đang lọc theo thẻ: biểu đồ nào chỉ tính việc có thẻ đó thì ghi thẻ cạnh tên, biểu đồ nào vẫn tính mọi việc thì nói rõ.
const only = () => (tagNow() ? ` ${tagPill(tagNow())}` : ''), allWork = () => (tagNow() ? ' This chart counts all tasks.' : '');
const hours = (m) => `${hrs(m)} h`, STATES = ['doing', 'blocked', 'todo'];
const none = (text, ic = 'check') => `<p class="calm">${icon(ic)}${text}</p>`;
const dim = (id) => (ui.member && ui.member !== id ? ' dim' : '');
const person = (m, info = '') => `<button class="name" data-act="focus" data-id="${esc(m.id)}" aria-pressed="${ui.member === m.id}" title="${esc(m.name)}" aria-label="${esc(m.name)}${info ? `, ${esc(info)}` : ''}. Show only this person">${avatar(m, true)}<span>${esc(short(m))}</span></button>`;
const who = (m, key, info) => `<span class="whois">${person(m, info)}${plus('who', m.id, `Add a task for ${m.name}`, key)}</span>`;

/* 1. Kế hoạch và thực tế */
function planChart(c) {
  if (!c) return panel('plan', `Progress against plan${only()}`, '', none('No tasks yet', 'list'));
  const gap = c.done - c.plan, span = Math.max(1, diffDays(c.from, c.to)), now = today(), X = (d) => ((diffDays(c.from, d) / span) * 100).toFixed(2), Y = (v) => (100 - v).toFixed(2);
  const line = (list, key) => list.map((x, i) => `${i ? 'L' : 'M'}${X(x.d)} ${Y(x[key])}`).join(''), past = c.days.filter((x) => x.done !== null), real = line(past, 'done');
  const every = Math.max(1, Math.ceil(span / 7 / 6)) * 7, ticks = []; for (let d = monday(addDays(c.from, 6)); d <= c.to; d = addDays(d, every)) ticks.push(d);
  const state = gap < -2 ? pill('t-rose', `${count(-gap, 'point')} behind plan`, 'alert') : gap > 2 ? pill('t-mint', `${count(gap, 'point')} ahead of plan`, 'check') : pill('t-mint', 'On plan', 'check');
  return panel('plan', `Progress against plan${only()}`, '', `<div class="hero"><b data-count="${c.done}">${c.done}%</b><span>done, plan ${c.plan}%</span>${state}</div>
  <p class="key"><span class="ln real">Actual</span><span class="ln plan">Plan</span></p>
  <div class="plot" tabindex="0" role="img" aria-label="Line chart from ${dmy(c.from)} to ${dmy(c.to)}. Today ${c.done}% is done and the plan is ${c.plan}%." data-days="${esc(JSON.stringify(c.days.map((x) => [x.d, Number(X(x.d)), Math.round(x.plan), x.done === null ? null : Math.round(x.done)])))}">
    ${[0, 50, 100].map((v) => `<i class="gl" style="top:${Y(v)}%"><small>${v}%</small></i>`).join('')}${ticks.map((d) => `<small class="tk" style="left:${X(d)}%">${dm(d)}</small>`).join('')}
    <i class="tl" style="left:${X(now)}%"><small>Today</small></i>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${real}L${X(past.at(-1).d)} 100L${X(past[0].d)} 100Z"/><path class="plan" d="${line(c.days, 'plan')}"/><path class="real" d="${real}"/></svg>
    <i class="dot" style="left:${X(now)}%;top:${Y(past.at(-1).done)}%"></i><i class="hair" hidden></i></div>`);
}
/* 2. Trạng thái */
function statusChart(list, tags) {
  const n = split(list), total = ORDER.reduce((s, k) => s + n[k], 0), used = ORDER.filter((k) => n[k]); if (!total) return panel('status', 'Task status', '', none('No tasks yet', 'list'));
  let at = 0; const cut = used.length > 1 ? .9 : 0;
  const arcs = ORDER.map((k) => { const len = (n[k] / total) * 100, a = `<circle class="s-${k}" cx="60" cy="60" r="48" pathLength="100" data-k="ring-${k}" style="--len:${Math.max(0, len - cut).toFixed(2)};--at:${at.toFixed(2)}"${tip(count(n[k], 'task'), `${nameOf(STATUSES, k)}, ${Math.round(len)}%`)}/>`; at += len; return a; }).join('');
  return panel(`status${tags ? ' tagged' : ''}`, `Task status${only()}`, '', `<div class="ringbox"><div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><mask id="sweep"><circle cx="60" cy="60" r="48" pathLength="100"/></mask><g mask="url(#sweep)">${arcs}</g></svg><p><b data-count="${total}" data-unit="">${total}</b><small>${total === 1 ? 'task' : 'tasks'}</small></p></div>
  <ul class="parts">${ORDER.map((k) => `<li><i class="s-${k}"></i>${nameOf(STATUSES, k)}<b>${n[k]}</b></li>`).join('')}</ul></div>${tags}`);
}
/* Bên dưới vòng trạng thái: mỗi thẻ một thanh, cùng bảng màu. Bấm vào thẻ thì cả Report chỉ tính các việc có thẻ đó. */
const TAGS = 5;
function tagChart(list, now) {
  const all = tagStats(list, now), on = tagKey(tagNow()), max = Math.max(1, ...all.map((x) => x.total)), bare = list.filter((t) => !tagsOf(t).length).length; if (!all.length) return '';
  const few = all.length > TAGS + 1 ? all.slice(0, TAGS) : all, pick = all.find((x) => x.key === on), show = ui.tags ? all : pick && !few.includes(pick) ? [...few.slice(0, -1), pick] : few;
  const row = (x, i) => { const info = [...ORDER.filter((k) => x[k]).map((k) => `${x[k]} ${nameOf(STATUSES, k).toLowerCase()}`), x.late ? `${x.late} overdue` : '', `Average progress ${x.pct}%`].filter(Boolean);
    return `<li class="${on && on !== x.key ? 'dim' : ''}" style="--i:${i}"><button id="tb-${esc(encodeURIComponent(x.key))}" class="name ${tagTone(x.name)}" data-act="by-tag" data-n="${esc(x.name)}" aria-pressed="${on === x.key}" title="${esc(x.name)}" aria-label="${esc(`Tag ${x.name}: ${[count(x.total, 'task'), ...info].join(', ')}. Show only this tag`)}"><span class="hash">${esc(x.name)}</span></button><div class="track"${tip(count(x.total, 'task'), `#${x.name}`, ...info)}><div class="stack">${ORDER.map((k) => `<i class="s-${k}" data-k="tag-${esc(x.key)}-${k}" style="--v:${((x[k] / max) * 100).toFixed(2)}"></i>`).join('')}<b>${x.total}</b></div></div></li>`; };
  return `<div class="bytag"><h4>By tag${bare ? `<small>${count(bare, 'task')} without a tag</small>` : ''}</h4><ul class="bars">${show.map(row).join('')}</ul>${all.length > few.length ? `<button id="tb-more" class="link" data-act="tags">${ui.tags ? 'Show fewer tags' : `Show all ${all.length} tags`}</button>` : ''}</div>`;
}
/* 3. Ai nhiều việc, ai ít việc */
// Hai cột cạnh nhau, mỗi cột một thước đo riêng: số việc đang mở, và số giờ còn phải làm (đã xếp lịch và chưa xếp).
function loadChart(rows, left) {
  const people = rows.filter((r) => r.m), max = Math.max(1, ...rows.map((r) => r.total)), most = Math.max(0, ...people.map((r) => r.total)), least = Math.min(...people.map((r) => r.total)), mean = people.reduce((s, r) => s + r.total, 0) / (people.length || 1);
  if (!people.length) return panel('load', 'Workload by person', '', none('No members yet', 'users'));
  const by = (n) => people.filter((r) => r.total === n).map((r) => esc(short(r.m)));
  const long = Math.max(0, ...people.map((r) => left(r.id).left)), top = Math.max(1, ...rows.map((r) => left(r.id).left)), avg = people.reduce((s, r) => s + left(r.id).left, 0) / people.length;
  const say = !most ? 'Nobody has an open task.' : `${most === least ? 'Everyone has the same number of tasks.' : `Most open tasks: <b>${names(by(most), 2)}</b>.${long ? '' : ` Fewest: <b>${names(by(least), 2)}</b>.`}`}${long ? ` Most hours left: <b>${names(people.filter((r) => left(r.id).left === long).map((r) => esc(short(r.m))), 2)}</b>.` : ''}`;
  const work = (r) => { const x = left(r.id), k = `hours-${esc(r.id || 'none')}`; return `<div class="track"${tip(`${hours(x.left)} left`, ...howFar(x), x.blank ? `${count(x.blank, 'task')} without a time` : '')}><div class="stack"><i class="w-plan" data-k="${k}-plan" style="--v:${((x.ahead / top) * 100).toFixed(2)}"></i><i class="w-rest" data-k="${k}-rest" style="--v:${((x.rest / top) * 100).toFixed(2)}"></i><b>${hrs(x.left)}</b></div></div>`; };
  const line = (v, max, text) => `<div class="track"><u style="--v:${((v / max) * 100).toFixed(2)}"><small>Average ${text}</small></u></div>`;
  const row = (r, i) => { const info = r.total ? [...STATES.filter((k) => r[k]).map((k) => `${r[k]} ${nameOf(STATUSES, k).toLowerCase()}`), r.late ? `${r.late} overdue` : '', r.subs ? `Including ${count(r.subs, 'sub task')} from others` : ''].filter(Boolean) : [], id = r.id || 'none';
    return `<li class="${r.m ? dim(r.id).trim() : ui.member ? 'dim' : ''}" style="--i:${i}">${r.m ? who(r.m, 'load', [count(r.total, 'open task'), ...info, ...(long ? [`${spell(left(r.id).left)} of work left`] : [])].join(', ')) : `<span class="name">${avatar(null, true)}<span>Unassigned</span></span>`}<div class="track"${tip(count(r.total, 'open task'), ...info)}><div class="stack">${STATES.map((k) => `<i class="s-${k}" data-k="load-${esc(id)}-${k}" style="--v:${((r[k] / max) * 100).toFixed(2)}"></i>`).join('')}<b>${r.total}</b></div></div>${long ? work(r) : ''}</li>`; };
  return panel('load', `Workload by person${only()}`, say, `<ul class="bars${long ? ' pairs' : ''}">${long ? '<li class="cols" aria-hidden="true"><span></span><span>Open tasks</span><span>Hours left</span></li>' : ''}${rows.map(row).join('')}${most > least || long ? `<li class="mean" aria-hidden="true"><span></span>${line(mean, max, Number(mean.toFixed(1)))}${long ? line(avg, top, hours(avg)) : ''}</li>` : ''}</ul>
  <p class="key">${STATES.map((k) => `<span><i class="s-${k}"></i>${nameOf(STATUSES, k)}</span>`).join('')}${long ? KEY.slice(1).join('') : ''}</p>`);
}
/* 4. Mỗi việc mất bao lâu: đã làm, đã xếp lịch, chưa xếp, và lúc dự kiến xong. Việc xong trong 2 tuần gần đây vẫn nằm lại để biết đã mất bao lâu. */
const KEY = ['<span><i class="w-done"></i>Done</span>', '<span><i class="w-plan"></i>Planned</span>', '<span><i class="w-rest"></i>Not planned yet</span>'], TIMES = 7;
const howFar = (x) => [x.done ? `${hours(x.done)} done` : '', x.ahead ? `${hours(x.ahead)} planned` : '', x.rest ? `${hours(x.rest)} not planned yet` : ''];
function timeChart(list, ups, now) {
  const plan = planNow(), since = addDays(now, -13), rows = list.map((t) => { const l = plan.of.get(t.id) ?? [], end = isOpen(t) ? null : track(t, ups, now).at(-1)[0]; return { t, end, x: timeOf(t, l), f: finishOf(t, l, plan.now) }; });
  const all = rows.filter((r) => r.x.total && (!r.end || r.end >= since)).sort((a, b) => b.x.total - a.x.total || a.t.title.localeCompare(b.t.title, 'vi')), open = rows.filter((r) => !r.end), blank = open.filter((r) => !r.x.total).length, timed = open.length - blank;
  if (!all.length) return panel('time', `Time per task${only()}`, '', none('No task has a time yet. Fill in “Time needed” in a task, or drag it into the Schedule.', 'clock'));
  const sum = (k) => open.reduce((n, r) => n + r.x[k], 0), max = all[0].x.total, shown = ui.times || all.length <= TIMES + 1 ? all : all.slice(0, TIMES);
  const say = `${timed ? `<b>${hours(sum('left'))}</b> left in ${count(timed, 'open task')}${sum('ahead') ? `, ${sum('rest') ? hours(sum('ahead')) : 'all'} planned` : ''}.` : 'No open task has a time yet.'}${blank && timed ? ` ${count(blank, 'task')} ${blank > 1 ? 'have' : 'has'} no time yet.` : ''}`;
  const row = ({ t, end, x, f }, i) => { const m = store.get('members', t.memberId), by = m?.name ?? 'Unassigned', len = end ? (x.past ? `Took ${hours(x.past)}` : `${hours(x.need)} estimated`) : `${hours(x.total)} in total`, at = f && `${f.day === now ? 'Today' : dm(f.day)}, ${clock(f.at)}`;
    const when = end ? `Done ${dm(end)}` : f ? `Planned finish: ${spoken(f.day)} at ${clock(f.at)}${f.passed ? '. It should be done by now' : ''}` : `${hours(x.rest)} to plan`, info = end ? [x.past && x.need ? `Estimated ${hours(x.need)}` : '', when] : [...howFar(x), f ? when : ''];
    return `<li style="--i:${i}"><button class="name" data-act="task" data-id="${esc(t.id)}" aria-label="${esc([t.title, by, len, ...info].filter(Boolean).join(', '))}">${avatar(m, true)}<span>${esc(t.title)}</span></button><div class="track"${tip(len, t.title, by, ...info)}><div class="stack">${[['done', x.done], ['plan', x.ahead], ['rest', x.rest]].map(([k, v]) => `<i class="w-${k}" data-k="time-${esc(t.id)}-${k}" style="--v:${((v / max) * 100).toFixed(2)}"></i>`).join('')}<b>${hours(x.total)}</b></div></div><small class="when${end ? ' did' : f?.passed ? ' past' : ''}">${end ? `${icon('check')}${when}` : f ? `${f.passed ? icon('alert') : ''}${at}` : when}</small></li>`; };
  return panel('time', `Time per task${only()}`, say, `<ul class="bars times"><li class="cols" aria-hidden="true"><span>Task</span><span>Time needed</span><span>Planned finish</span></li>${shown.map(row).join('')}</ul>
  <p class="key">${KEY.join('')}${all.length > TIMES + 1 ? `<button type="button" id="rt-more" class="link" data-act="times" aria-expanded="${!!ui.times}">${ui.times ? 'Show fewer' : `Show all ${all.length} tasks`}</button>` : ''}</p>`);
}
/* 5. Giờ đã xếp trong tuần của từng người, tách riêng tăng ca. Bấm vào một ngày để mở lịch của ngày đó. */
let week = ''; // thứ Hai của tuần đang xem, trống là tuần này
export const moveWeek = (n) => { const now = monday(today()), to = addDays(week || now, n * 7); week = !n || to === now ? '' : to; };
function weekChart(members, off) {
  const from = week || monday(today()), days = Array.from({ length: 7 }, (_, i) => addDays(from, i)), hoursOn = workHours(), shift = (d) => shiftOn(d, off, hoursOn), rows = planned(days, members, planNow().list, shift), cap = days.reduce((n, d) => { const x = shift(d); return n + (x ? x[1] - x[0] : 0); }, 0);
  const max = Math.max(600, ...rows.flatMap((r) => r.cells.map((c) => c.all))), extra = rows.filter((r) => r.over).sort((a, b) => b.over - a.over), any = rows.some((r) => r.all), nth = diffDays(monday(today()), from) / 7, name = { '-1': 'last week', 0: 'this week', 1: 'next week' }[nth] ?? `in week ${weekNo(from)}`;
  const nav = `<div class="wnav" role="group" aria-label="Week"><button type="button" id="rw-prev" data-act="rep-week" data-n="-1" aria-label="Previous week" title="Previous week">${icon('prev')}</button><button type="button" id="rw-now" data-act="rep-week" data-n="0"${week ? ' title="Back to this week"' : ' disabled'}>${dates(from, days[6])}</button><button type="button" id="rw-next" data-act="rep-week" data-n="1" aria-label="Next week" title="Next week">${icon('next')}</button></div>`;
  const say = !any ? `Nothing is planned ${name}.` : `${extra.length ? `Overtime: ${names(extra.map((r) => `<b>${esc(short(r.m))}</b> ${hours(r.over)}`))}.` : `No overtime ${name}.`}`;
  const cell = (r, c, i, j) => { const d = days[j], text = c.all ? `${spell(c.all)} planned${c.over ? `, ${spell(c.over)} overtime` : ''}` : 'Nothing planned', at = `${weekday(d)} ${dm(d)}`, tasks = [...new Set(c.list.map((b) => b.s?.title ?? b.t.title))];
    return `<td role="cell" class="${d === today() ? 'now' : ''}"><button type="button" class="hr" data-act="plan-day" data-n="${d}" data-id="${esc(r.m.id)}" aria-label="${esc(`${r.m.name}, ${at}: ${text}. Open the schedule`)}"${tip(text, `${r.m.name}, ${at}`, ...tasks.slice(0, 5).map((t) => `– ${t}`), tasks.length > 5 ? `and ${tasks.length - 5} more` : '')}><i style="--i:${i + j};--on:${((c.on / max) * 100).toFixed(1)};--ot:${((c.over / max) * 100).toFixed(1)}"></i>${c.all ? `<span>${hrs(c.all)}</span>` : ''}</button></td>`; };
  const table = !rows.length ? none('No members yet', 'users') : `<table class="heat week-hours" role="table" aria-label="Planned hours, ${dates(from, days[6])}"><thead role="rowgroup"><tr role="row"><td role="cell"></td>${days.map((d) => { const h = holidayOn(d, off); return `<th scope="col" role="columnheader" class="${d === today() ? 'now' : shift(d) ? '' : 'rest'}"${h ? ` title="${esc(h.name)}"` : ''}><small>${weekday(d).slice(0, 2)}</small>${Number(d.slice(8))}</th>`; }).join('')}<th scope="col" role="columnheader" class="sum">Total</th><th scope="col" role="columnheader" class="sum">Overtime</th></tr></thead>
  <tbody role="rowgroup">${rows.map((r, i) => `<tr role="row" class="${dim(r.m.id).trim()}"><th scope="row" role="rowheader">${person(r.m)}</th>${r.cells.map((c, j) => cell(r, c, i, j)).join('')}<td role="cell" class="sum">${r.all ? `<b>${hours(r.all)}</b>` : '–'}</td><td role="cell" class="sum ot">${r.over ? `<b>${hours(r.over)}</b>` : '–'}</td></tr>`).join('')}</tbody></table>`;
  return `<section class="chart c-week"><div class="ctop"><h3>Planned hours</h3>${nav}</div><p class="say">${say}${allWork()}</p>${table}
  <p class="key"><span><i class="w-plan"></i>Working hours, ${hours(cap)} ${name}</span><span><i class="w-over"></i>Overtime</span></p></section>`;
}
/* 6. Ai rảnh trong 3 tuần tới */
const step = (n) => Math.min(4, n);
function busyChart({ days, rows }) {
  const title = `Who is free in the next ${Math.ceil(days.length / 5)} weeks`;
  if (!rows.length) return panel('busy', title, '', none('No members yet', 'users'));
  const sum = rows.map((r) => ({ name: esc(short(r.m)), n: r.cells.reduce((s, c) => s + c.length, 0) })), low = Math.min(...sum.map((x) => x.n)), free = sum.filter((x) => x.n === low).map((x) => x.name);
  const weeks = []; for (const d of days) { const k = monday(d); if (weeks.at(-1)?.k === k) weeks.at(-1).n++; else weeks.push({ k, n: 1 }); }
  const starts = new Set(weeks.map((w) => days.find((d) => monday(d) === w.k)));
  return panel('busy', title, !sum.some((x) => x.n) ? 'Everyone is free.' : free.length === rows.length ? 'Everyone has the same amount of planned work.' : `<b>${names(free)}</b> ${free.length > 1 ? 'have' : 'has'} the most room for new work.${allWork()}`, `<table class="heat"><thead><tr aria-hidden="true"><td></td>${weeks.map((w) => `<th colspan="${w.n}">${w.n > 1 ? `W${weekNo(w.k)}` : ''}</th>`).join('')}</tr><tr><td></td>${days.map((d) => `<th scope="col" class="${starts.has(d) ? 'wk' : ''}${d === today() ? ' now' : ''}"><small>${weekday(d).slice(0, 2)}</small>${Number(d.slice(8))}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r, i) => `<tr class="${dim(r.m.id).trim()}"><th scope="row">${who(r.m, 'busy')}</th>${r.cells.map((c, j) => `<td class="${starts.has(days[j]) ? 'wk' : ''}"><i class="h${step(c.length)}" style="--i:${i + j}"${tip(c.length ? count(c.length, 'task') : 'Free', `${r.m.name}, ${weekday(days[j])} ${dm(days[j])}`, ...c.slice(0, 5).map((t) => `– ${t.title}`), c.length > 5 ? `and ${c.length - 5} more` : '')}><span class="sr">${c.length}</span></i></td>`).join('')}</tr>`).join('')}</tbody></table>
  <p class="key scale"><span>Free</span>${[0, 1, 2, 3, 4].map((n) => `<i class="h${n}"></i>`).join('')}<span>4+ tasks a day</span></p>`);
}
/* 7. Hạn: đã trễ và sắp tới */
const ROWS = 7;
function dueChart(list) {
  const late = list.filter((x) => x.n < 0), soon = list.length - late.length, shown = list.slice(0, ROWS); if (!list.length) return panel('due', `Overdue and due soon${only()}`, '', none('Nothing is due in the next 7 days'));
  const left = Math.max(0, ...shown.map((x) => -x.n)), right = Math.max(late.length === shown.length ? 0 : 3, ...shown.map((x) => x.n)), all = left + right || 1;
  const say = `${late.length ? `<b>${late.length} overdue</b>` : 'Nothing overdue'}, ${soon} due in the next 7 days.`;
  const row = ({ t, n }, i) => { const m = store.get('members', t.memberId), by = m?.name ?? 'Unassigned', text = n < 0 ? `${count(-n, 'day')} late` : n ? `${count(n, 'day')} left` : 'Due today';
    return `<li style="--i:${i}"><button class="name" data-act="task" data-id="${esc(t.ref ?? t.id)}" aria-label="${esc(`${t.title}, ${by}, ${text}`)}"${tip(text, t.title, `${by}, ${Math.round(clamp(Number(t.progress) || 0, 0, 100))}% done`)}>${avatar(m, true)}<span>${esc(t.title)}</span></button><div class="track"${tip(text, t.title, by)}><i class="${n < 0 ? 'late' : 'soon'}" data-k="due-${esc(t.id)}" style="--v:${((Math.abs(n) / all) * 100).toFixed(2)}"><b>${Math.abs(n)}</b></i></div></li>`; };
  return panel('due', `Overdue and due soon${only()}`, say, `<ul class="bars due" style="--z:${((left / all) * 100).toFixed(2)}"><li class="zero" aria-hidden="true"><span></span><div class="track"><u><small>Today</small></u></div></li>${shown.map(row).join('')}</ul>
  <p class="key">${late.length ? '<span><i class="late"></i>Days late</span>' : ''}<span><i class="soon"></i>Days left</span>${list.length > ROWS ? `<span>${list.length - ROWS} more on Kanban</span>` : ''}</p>`);
}
/* 8. Ai chưa cập nhật */
function habitChart({ days, rows }) {
  if (!rows.length) return panel('habit', 'Daily updates', '', none('No members yet', 'users'));
  const now = today(), live = days.at(-1) === now, miss = live ? rows.filter((r) => r.cells.at(-1).state === 'no').map((r) => esc(short(r.m))) : [];
  const say = !live ? 'Today is a day off.' : miss.length ? `Not updated today: <b>${names(miss, 2)}</b>.` : rows.some((r) => r.cells.at(-1).state) ? 'Everyone is up to date today.' : 'No update is needed today.';
  return panel('habit', 'Daily updates', say + allWork(), `<table class="heat dots"><thead><tr><td></td>${days.map((d) => `<th scope="col" class="${d === now ? 'now' : ''}"><small>${weekday(d).slice(0, 2)}</small>${Number(d.slice(8))}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r, i) => `<tr class="${dim(r.m.id).trim()}"><th scope="row">${person(r.m)}</th>${r.cells.map((c, j) => { const text = c.state === 'yes' ? count(c.k, 'task') + ' updated' : c.state === 'no' ? 'No update' : 'Nothing to report'; return `<td><i class="u${c.state || 'x'}" style="--i:${i + j}"${tip(text, `${r.m.name}, ${weekday(days[j])} ${dm(days[j])}`)}><span class="sr">${text}</span></i></td>`; }).join('')}</tr>`).join('')}</tbody></table>
  <p class="key"><span><i class="uyes"></i>Updated</span><span><i class="uno"></i>No update</span></p>`);
}
const three = (n) => (n > 2 ? 4 : n); // bảng tóm tắt chỉ cần 3 mức, đủ đậm để đọc được số bên trong
/* Summary: cả nhóm trong một bảng, mỗi người một dòng. Bên trên là % chung và trạng thái của các công việc. */
function glance(c, n, rows, plan, today_, left) {
  const total = ORDER.reduce((s, k) => s + n[k], 0), max = Math.max(1, ...rows.map((r) => r.total)), gap = c ? c.done - c.plan : 0, long = Math.max(0, ...rows.map((r) => left(r.id).left)), all = rows.reduce((s, r) => s + (ui.member && ui.member !== r.id ? 0 : left(r.id).left), 0);
  const top = `<section class="chart sumtop"><div class="hero"><b data-count="${c?.done ?? 0}">${c?.done ?? 0}%</b><span>done, plan ${c?.plan ?? 0}%</span>${gap < -2 ? pill('t-rose', `${count(-gap, 'point')} behind plan`, 'alert') : pill('t-mint', gap > 2 ? `${count(gap, 'point')} ahead of plan` : 'On plan', 'check')}${only()}</div>
  <div class="stack whole" role="img" aria-label="${ORDER.map((k) => `${n[k]} ${nameOf(STATUSES, k)}`).join(', ')}">${ORDER.map((k) => `<i class="s-${k}" data-k="sum-${k}" style="--v:${((n[k] / (total || 1)) * 100).toFixed(2)}"${tip(count(n[k], 'task'), nameOf(STATUSES, k))}></i>`).join('')}</div>
  <p class="key">${ORDER.map((k) => `<span><i class="s-${k}"></i>${nameOf(STATUSES, k)} <b>${n[k]}</b></span>`).join('')}${all ? `<span>${icon('clock')}Hours left <b>${hours(all)}</b></span>` : ''}</p></section>`;
  const row = (r, i) => { const next = plan.rows.find((x) => x.m.id === r.id)?.cells ?? [], said = today_.get(r.id), id = r.id || 'none', x = left(r.id);
    return `<tr role="row" class="${r.m ? dim(r.id).trim() : ui.member ? 'dim' : ''}"><th scope="row" role="rowheader">${r.m ? who(r.m, 'sum') : `<span class="name">${avatar(null, true)}<span>Unassigned</span></span>`}</th>
    <td role="cell"><div class="track"${tip(count(r.total, 'open task'), ...STATES.filter((k) => r[k]).map((k) => `${r[k]} ${nameOf(STATUSES, k).toLowerCase()}`))}><div class="stack" style="--i:${i}">${STATES.map((k) => `<i class="s-${k}" data-k="load-${esc(id)}-${k}" style="--v:${((r[k] / max) * 100).toFixed(2)}"></i>`).join('')}<b>${r.total}</b></div></div></td>
    ${long ? `<td role="cell" class="hrs"><div class="track"${tip(`${hours(x.left)} left`, ...howFar(x), x.blank ? `${count(x.blank, 'task')} without a time` : '')}><div class="stack" style="--i:${i}"><i class="w-plan" data-k="hours-${esc(id)}-plan" style="--v:${((x.ahead / long) * 100).toFixed(2)}"></i><i class="w-rest" data-k="hours-${esc(id)}-rest" style="--v:${((x.rest / long) * 100).toFixed(2)}"></i><b>${hours(x.left)}</b></div></div></td>` : ''}
    <td role="cell" class="mid">${r.late ? pill('t-rose', String(r.late), 'clock') : '<span class="muted">0</span>'}</td>
    ${plan.days.map((d, j) => `<td role="cell" class="mid ahead"><i class="h${three(next[j]?.length ?? 0)}" style="--i:${i + j}"${tip(next[j]?.length ? count(next[j].length, 'task') : 'Free', `${r.m?.name ?? 'Unassigned'}, ${weekday(d)} ${dm(d)}`, ...(next[j] ?? []).slice(0, 5).map((t) => `– ${t.title}`))}>${next[j]?.length || ''}<span class="sr">${next[j]?.length ? '' : 'Free'}</span></i></td>`).join('')}
    <td role="cell" class="mid">${said === 'yes' ? pill('t-mint', 'Yes', 'check') : said === 'no' ? pill('t-slate', 'Not yet', 'clock') : '<span class="muted">–</span>'}</td></tr>`; };
  return `${top}<section class="chart sumteam"><h3>Team at a glance</h3><div class="wideonly"><table role="table"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Person</th><th scope="col" role="columnheader">Open tasks</th>${long ? '<th scope="col" role="columnheader" class="hrs">Hours left</th>' : ''}<th scope="col" role="columnheader" class="mid">Overdue</th>${plan.days.map((d) => `<th scope="col" role="columnheader" class="mid ahead${d === today() ? ' now' : ''}"><small>${weekday(d)}</small>${dm(d)}</th>`).join('')}<th scope="col" role="columnheader" class="mid">Updated today</th></tr></thead><tbody role="rowgroup">${rows.map(row).join('')}</tbody></table></div>
  <p class="key">${STATES.map((k) => `<span><i class="s-${k}"></i>${nameOf(STATUSES, k)}</span>`).join('')}${long ? KEY.slice(1).join('') : ''}<span class="scale">Tasks a day ${[1, 2, 3].map((x) => `<i class="h${three(x)}">${x}${x > 2 ? '+' : ''}</i>`).join('')}</span>${tagNow() ? '<span>The day columns count all tasks.</span>' : ''}</p></section>`;
}
const saidToday = ({ days, rows }, now) => new Map(days[0] === now ? rows.map((r) => [r.m.id, r.cells[0].state]) : []); // ngày nghỉ thì không cần báo cáo
export function reportView() {
  const now = today(), off = holidays(), all = store.all('tasks'), mine = chosen(), ups = store.all('updates'), members = store.all('members');
  // Khối lượng việc của một người gồm cả việc nhỏ người khác giao cho họ.
  const g = tagNow(), work = expand(all), some = g ? expand(all.filter((t) => hasTag(t, g))) : work, rows = load(some, members, now), order = rows.filter((r) => r.m).map((r) => r.m); // mọi biểu đồ theo người dùng chung một thứ tự
  // Giờ còn lại của từng người. Việc chưa giao, hoặc của người đã xóa khỏi danh sách, thì gộp vào dòng Unassigned.
  const time = hasPlans(), sums = time ? workload(g ? all.filter((t) => hasTag(t, g)) : all, planNow().list) : new Map(), zero = { ahead: 0, rest: 0, left: 0, blank: 0 }, known = new Set(members.map((m) => m.id));
  const lost = [...sums].filter(([id]) => !known.has(id)).reduce((a, [, x]) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + x[k]])), zero), left = (id) => (id ? sums.get(id) : lost) ?? zero;
  const top = head(`Report, ${weekday(now)} ${dmy(now)}`, peopleGroup(), tagGroup()), line = (...charts) => `<div class="rrow">${charts.join('')}</div>`;
  if (isBrief()) return `${top}<div class="glance">${glance(curve(mine, ups, off, now), split(mine), rows, busy(work, order, off, now, 5), saidToday(habit(all, ups, order, off, now, 1), now), left)}</div>`;
  const free = busyChart(busy(work, order, off, now, innerWidth > 600 ? 15 : 10)), notes = habitChart(habit(all, ups, order, off, now)), due = dueChart(deadlines(some.filter((t) => !ui.member || t.memberId === ui.member), now));
  return `${top}<div class="report" style="--rows:${Math.max(rows.length, 1)}">${line(planChart(curve(mine, ups, off, now)), statusChart(mine, tagChart(ofPerson(), now)), loadChart(rows, left))}${time ? line(timeChart(mine, ups, now), weekChart(order, off), due) + line(free, notes) : line(due, free, notes)}</div>`;
}

/* ---------- Chuyển động ---------- */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches, EASE = 'cubic-bezier(.2,.8,.2,1)', VARS = ['--v', '--at', '--len'];
const said = new Map(); // số lớn đang hiện, để lần sau chạy tiếp từ số đó
function countTo(b, from, to, unit) {
  const t0 = performance.now(), run = (t) => { const k = Math.min(1, (t - t0) / 800); b.textContent = `${Math.round(from + (to - from) * (1 - (1 - k) ** 3))}${unit}`; if (k < 1 && b.isConnected) requestAnimationFrame(run); };
  run(t0); requestAnimationFrame(run);
}
// Dữ liệu đổi khi đang mở Report: cột, vòng và số chạy từ giá trị cũ sang giá trị mới, không vẽ lại từ đầu.
export function rememberReport(root) {
  const old = new Map([...root.querySelectorAll('[data-k]')].map((e) => [e.dataset.k, VARS.map((v) => e.style.getPropertyValue(v))])), path = root.querySelector('path.real')?.getAttribute('d');
  return (next) => {
    if (calm()) return;
    for (const e of next.querySelectorAll('[data-k]')) {
      const was = old.get(e.dataset.k), a = {}, b = {}; VARS.forEach((v, i) => { const now = e.style.getPropertyValue(v); if (now && was?.[i] !== now) { a[v] = was?.[i] || '0'; b[v] = now; } });
      if (Object.keys(b).length) e.animate([a, b], { duration: 600, easing: EASE });
    }
    const svg = next.querySelector('.plot svg'); if (svg && svg.querySelector('.real').getAttribute('d') !== path) svg.animate([{ clipPath: 'inset(-8px 100% -8px 0)' }, { clipPath: 'inset(-8px 0 -8px 0)' }], { duration: 800, easing: EASE });
  };
}
/* ---------- Chú thích khi rê chuột, chạm hoặc dùng bàn phím ---------- */
const box = () => document.getElementById('tip') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tip', hidden: true, ariaHidden: 'true' }));
function showTip(lines, x, y) {
  const el = box(); el.replaceChildren(...lines.map((t, i) => { const p = document.createElement(i ? 'span' : 'b'); p.textContent = t; return p; })); el.hidden = false;
  const r = el.getBoundingClientRect(); el.style.left = `${clamp(x - r.width / 2, 8, innerWidth - r.width - 8)}px`; el.style.top = `${y - r.height - 10 > 8 ? y - r.height - 10 : y + 18}px`;
}
const hideTip = () => { const el = document.getElementById('tip'); if (el) el.hidden = true; };
addEventListener('scroll', hideTip, { capture: true, passive: true }); addEventListener('hashchange', hideTip); addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
export function bindReport(root) {
  hideTip();
  const fresh = root.classList.contains('play');
  for (const b of root.querySelectorAll('[data-count]')) { const key = b.closest('.chart').className, to = Number(b.dataset.count), from = fresh ? 0 : said.get(key) ?? to; said.set(key, to); if (from !== to && !calm()) countTo(b, from, to, b.dataset.unit ?? '%'); }
  const over = (e) => { const el = e.target.closest?.('[data-tip]'); if (!el) return hideTip(); const r = el.getBoundingClientRect(); showTip(el.dataset.tip.split('\n'), e.type === 'focusin' ? r.left + r.width / 2 : e.clientX, e.type === 'focusin' ? r.top : Math.min(e.clientY, r.top + r.height / 2)); };
  root.addEventListener('pointermove', (e) => { if (!e.target.closest?.('.plot')) over(e); }); root.addEventListener('pointerleave', hideTip); root.addEventListener('focusin', (e) => { if (e.target.matches('[data-tip]:focus-visible')) over(e); }); root.addEventListener('focusout', hideTip);
  const plot = root.querySelector('.plot'); if (!plot) return;
  // Đường kẻ dọc bám theo ngày gần nhất và đọc cả hai đường cùng lúc.
  const days = JSON.parse(plot.dataset.days), hair = plot.querySelector('.hair'), here = days.findLastIndex((x) => x[3] !== null); let at = here;
  const read = (i) => { at = clamp(i, 0, days.length - 1); const [d, x, plan, done] = days[at], r = plot.getBoundingClientRect(); hair.hidden = false; hair.style.left = `${x}%`; showTip([`${weekday(d)} ${dm(d)}`, ...(done === null ? [] : [`Actual ${done}%`]), `Plan ${plan}%`], r.left + (r.width * x) / 100, r.top + 14); };
  const end = () => { hair.hidden = true; at = here; hideTip(); };
  plot.addEventListener('pointermove', (e) => { const r = plot.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 100; read(days.reduce((best, v, i) => (Math.abs(v[1] - x) < Math.abs(days[best][1] - x) ? i : best), 0)); });
  plot.addEventListener('pointerleave', end); plot.addEventListener('blur', end);
  plot.addEventListener('focus', () => { if (plot.matches(':focus-visible')) read(at); }); plot.addEventListener('keydown', (e) => { const n = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (n) { e.preventDefault(); read(at + n); } });
}
