// Tab Report: chỉ dùng biểu đồ, liếc qua là biết dự án tới đâu, ai nhiều việc, ai rảnh và cần nhắc ai.
import { esc, today, addDays, diffDays, dm, dmy, weekday, weekNo, monday, clamp } from '../util.js';
import { store } from '../store.js';
import { holidays } from '../holidays.js';
import { STATUSES, nameOf } from '../model.js';
import { avatar, pill, plus, tagPill } from '../ui.js';
import { icon } from '../icons.js';
import { curve, split, load, busy, deadlines, habit, expand, isOpen } from '../stats.js';
import { tagsOf, hasTag, tagStats, tagKey, tagTone } from '../tags.js';
import { head, peopleGroup, tagGroup, chosen, ofPerson, tagNow, short, ui, isBrief } from './tasks.js';

const ORDER = ['done', 'doing', 'blocked', 'todo'], count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const names = (list, max = 3) => (list.length > max ? `${list.slice(0, max - 1).join(', ')} and ${list.length - max + 1} more` : list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? '');
// Dòng đầu của chú thích là số chính, các dòng sau là chi tiết.
const tip = (...lines) => ` data-tip="${esc(lines.filter(Boolean).join('\n'))}"`;
const panel = (name, title, say, body) => `<section class="chart c-${name}"><h3>${title}</h3>${say ? `<p class="say">${say}</p>` : ''}${body}</section>`;
// Đang lọc theo thẻ: biểu đồ nào chỉ tính việc có thẻ đó thì ghi thẻ cạnh tên, biểu đồ nào vẫn tính mọi việc thì nói rõ.
const only = () => (tagNow() ? ` ${tagPill(tagNow())}` : ''), allWork = () => (tagNow() ? ' This chart counts all tasks.' : '');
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
function loadChart(rows) {
  const people = rows.filter((r) => r.m), max = Math.max(1, ...rows.map((r) => r.total)), most = Math.max(0, ...people.map((r) => r.total)), least = Math.min(...people.map((r) => r.total)), mean = people.reduce((s, r) => s + r.total, 0) / (people.length || 1);
  if (!people.length) return panel('load', 'Workload by person', '', none('No members yet', 'users'));
  const by = (n) => people.filter((r) => r.total === n).map((r) => esc(short(r.m)));
  const say = !most ? 'Nobody has an open task.' : most === least ? 'Work is spread evenly.' : `Most open tasks: <b>${names(by(most), 2)}</b>. Fewest: <b>${names(by(least), 2)}</b>.`;
  const row = (r, i) => { const info = r.total ? [...['doing', 'blocked', 'todo'].filter((k) => r[k]).map((k) => `${r[k]} ${nameOf(STATUSES, k).toLowerCase()}`), r.late ? `${r.late} overdue` : '', r.subs ? `Including ${count(r.subs, 'sub task')} from others` : ''].filter(Boolean) : [], id = r.id || 'none';
    return `<li class="${r.m ? dim(r.id).trim() : ui.member ? 'dim' : ''}" style="--i:${i}">${r.m ? who(r.m, 'load', [count(r.total, 'open task'), ...info].join(', ')) : `<span class="name">${avatar(null, true)}<span>Unassigned</span></span>`}<div class="track"${tip(count(r.total, 'open task'), ...info)}><div class="stack">${['doing', 'blocked', 'todo'].map((k) => `<i class="s-${k}" data-k="load-${esc(id)}-${k}" style="--v:${((r[k] / max) * 100).toFixed(2)}"></i>`).join('')}<b>${r.total}</b></div></div></li>`; };
  return panel('load', `Workload by person${only()}`, say, `<ul class="bars">${rows.map(row).join('')}${most > least ? `<li class="mean" aria-hidden="true"><span></span><div class="track"><u style="--v:${((mean / max) * 100).toFixed(2)}"><small>Average ${Number(mean.toFixed(1))}</small></u></div></li>` : ''}</ul>
  <p class="key">${['doing', 'blocked', 'todo'].map((k) => `<span><i class="s-${k}"></i>${nameOf(STATUSES, k)}</span>`).join('')}</p>`);
}
/* 4. Ai rảnh trong 3 tuần tới */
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
/* 5. Hạn: đã trễ và sắp tới */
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
/* 6. Ai chưa cập nhật */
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
function glance(c, n, rows, plan, today_) {
  const total = ORDER.reduce((s, k) => s + n[k], 0), max = Math.max(1, ...rows.map((r) => r.total)), gap = c ? c.done - c.plan : 0;
  const top = `<section class="chart sumtop"><div class="hero"><b data-count="${c?.done ?? 0}">${c?.done ?? 0}%</b><span>done, plan ${c?.plan ?? 0}%</span>${gap < -2 ? pill('t-rose', `${count(-gap, 'point')} behind plan`, 'alert') : pill('t-mint', gap > 2 ? `${count(gap, 'point')} ahead of plan` : 'On plan', 'check')}${only()}</div>
  <div class="stack whole" role="img" aria-label="${ORDER.map((k) => `${n[k]} ${nameOf(STATUSES, k)}`).join(', ')}">${ORDER.map((k) => `<i class="s-${k}" data-k="sum-${k}" style="--v:${((n[k] / (total || 1)) * 100).toFixed(2)}"${tip(count(n[k], 'task'), nameOf(STATUSES, k))}></i>`).join('')}</div>
  <p class="key">${ORDER.map((k) => `<span><i class="s-${k}"></i>${nameOf(STATUSES, k)} <b>${n[k]}</b></span>`).join('')}</p></section>`;
  const row = (r, i) => { const next = plan.rows.find((x) => x.m.id === r.id)?.cells ?? [], said = today_.get(r.id), id = r.id || 'none';
    return `<tr class="${r.m ? dim(r.id).trim() : ui.member ? 'dim' : ''}"><th scope="row">${r.m ? who(r.m, 'sum') : `<span class="name">${avatar(null, true)}<span>Unassigned</span></span>`}</th>
    <td><div class="track"${tip(count(r.total, 'open task'), ...['doing', 'blocked', 'todo'].filter((k) => r[k]).map((k) => `${r[k]} ${nameOf(STATUSES, k).toLowerCase()}`))}><div class="stack" style="--i:${i}">${['doing', 'blocked', 'todo'].map((k) => `<i class="s-${k}" data-k="load-${esc(id)}-${k}" style="--v:${((r[k] / max) * 100).toFixed(2)}"></i>`).join('')}<b>${r.total}</b></div></div></td>
    <td class="mid">${r.late ? pill('t-rose', String(r.late), 'clock') : '<span class="muted">0</span>'}</td>
    ${plan.days.map((d, j) => `<td class="mid ahead"><i class="h${three(next[j]?.length ?? 0)}" style="--i:${i + j}"${tip(next[j]?.length ? count(next[j].length, 'task') : 'Free', `${r.m?.name ?? 'Unassigned'}, ${weekday(d)} ${dm(d)}`, ...(next[j] ?? []).slice(0, 5).map((t) => `– ${t.title}`))}>${next[j]?.length || ''}<span class="sr">${next[j]?.length ? '' : 'Free'}</span></i></td>`).join('')}
    <td class="mid">${said === 'yes' ? pill('t-mint', 'Yes', 'check') : said === 'no' ? pill('t-slate', 'Not yet', 'clock') : '<span class="muted">–</span>'}</td></tr>`; };
  return `${top}<section class="chart sumteam"><h3>Team at a glance</h3><div class="wideonly"><table><thead><tr><th scope="col">Person</th><th scope="col">Open tasks</th><th scope="col" class="mid">Overdue</th>${plan.days.map((d) => `<th scope="col" class="mid ahead${d === today() ? ' now' : ''}"><small>${weekday(d)}</small>${dm(d)}</th>`).join('')}<th scope="col" class="mid">Updated today</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>
  <p class="key">${['doing', 'blocked', 'todo'].map((k) => `<span><i class="s-${k}"></i>${nameOf(STATUSES, k)}</span>`).join('')}<span class="scale">Tasks a day ${[1, 2, 3].map((x) => `<i class="h${three(x)}">${x}${x > 2 ? '+' : ''}</i>`).join('')}</span>${tagNow() ? '<span>The day columns count all tasks.</span>' : ''}</p></section>`;
}
const saidToday = ({ days, rows }, now) => new Map(days[0] === now ? rows.map((r) => [r.m.id, r.cells[0].state]) : []); // ngày nghỉ thì không cần báo cáo
export function reportView() {
  const now = today(), off = holidays(), all = store.all('tasks'), mine = chosen(), ups = store.all('updates'), members = store.all('members');
  // Khối lượng việc của một người gồm cả việc nhỏ người khác giao cho họ.
  const g = tagNow(), work = expand(all), some = g ? expand(all.filter((t) => hasTag(t, g))) : work, rows = load(some, members, now), order = rows.filter((r) => r.m).map((r) => r.m); // mọi biểu đồ theo người dùng chung một thứ tự
  const top = head(`Report, ${weekday(now)} ${dmy(now)}`, peopleGroup(), tagGroup());
  if (isBrief()) return `${top}<div class="glance">${glance(curve(mine, ups, off, now), split(mine), rows, busy(work, order, off, now, 5), saidToday(habit(all, ups, order, off, now, 1), now))}</div>`;
  return `${top}<div class="report" style="--rows:${Math.max(rows.length, 1)}">${planChart(curve(mine, ups, off, now))}${statusChart(mine, tagChart(ofPerson(), now))}${loadChart(rows)}${busyChart(busy(work, order, off, now, innerWidth > 600 ? 15 : 10))}${habitChart(habit(all, ups, order, off, now))}${dueChart(deadlines(some.filter((t) => !ui.member || t.memberId === ui.member), now))}</div>`;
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
