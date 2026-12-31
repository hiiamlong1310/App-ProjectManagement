import { esc, today, addDays, diffDays, dm, dmy, dates, monthYear, weekday, weekNo, isWeekend, parse, iso, monday, newId, num, clamp, splitLinks } from '../util.js';
import { store } from '../store.js';
import { holidays, holidayOn } from '../holidays.js';
import { STATUSES, PRIORITIES, IMPORTANCE, levelOf, nameOf, isLate, applyProgress, applyStatus, askFor, settle, subsOf, subCount, fromSubs, markSubs, takeSubs, clash } from '../model.js';
import { form, people, options, quick, tagFor, pill, meter, figure, avatar, faceOf, plus, subNote, linkList, linkProblem, seek, called, tagPill, tagRow } from '../ui.js';
import { access, isManager, canUpdate, hasRequests, hasExtras, hasNew, hasTags, oldDatabase } from '../access.js';
import { icon } from '../icons.js';
import { docsLike } from '../tree.js';
import { tagsOf, hasTag, tagUse, tagKey, tagTone } from '../tags.js';
import { dragCards } from './drag.js';
import { subBar, subList, subTick, subsField, askSubs, tick, unfolded } from './subs.js';

const who = (id) => store.get('members', id)?.name ?? 'Unassigned';
export const ui = { tab: 'today', member: '', everyone: false, tag: '', tags: false, zoom: 'day', day: today(), start: null };
// Mở app thì mọi tab chọn sẵn chính mình thay vì Everyone. Tắt được bằng nút gạt trong Settings, nhớ trên từng máy.
let mine = (() => { try { return localStorage.getItem('pm-mine') !== '0'; } catch { return true; } })();
export const mineFirst = () => mine;
export const goHome = () => { ui.member = mine && store.get('members', store.me) ? store.me : ''; };
export function setMineFirst(on) { mine = on; try { localStorage.setItem('pm-mine', on ? '1' : '0'); } catch { /* chỉ nhớ tới khi đóng app */ } goHome(); }
// Summary: mỗi việc một dòng. Từng tab nhớ riêng, giữ lại cho lần mở sau.
const briefs = (() => { try { return JSON.parse(localStorage.getItem('pm-brief')) ?? {}; } catch { return {}; } })();
export const isBrief = () => !!briefs[ui.tab];
export function setBrief(on) { briefs[ui.tab] = on; try { localStorage.setItem('pm-brief', JSON.stringify(briefs)); } catch { /* chỉ nhớ tới khi đóng app */ } }
// Những việc vừa mở, mới nhất trước: khung tìm kiếm hiện sẵn để mở lại không cần gõ.
export const recent = () => { try { const l = JSON.parse(localStorage.getItem('pm-recent')); return Array.isArray(l) ? l : []; } catch { return []; } };
const visit = (id) => { try { localStorage.setItem('pm-recent', JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 12))); } catch { /* không nhớ cũng không sao */ } };
export const byEnd = (a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0);
export const ofPerson = () => store.all('tasks').filter((t) => !ui.member || t.memberId === ui.member);
// Thẻ đang lọc ở Kanban, Gantt, Eisenhower và Report. Thẻ đã bị gỡ khỏi mọi việc thì coi như không lọc.
export const tagNow = () => (ui.tag && store.all('tasks').some((t) => hasTag(t, ui.tag)) ? ui.tag : '');
export const chosen = () => { const g = tagNow(); return ofPerson().filter((t) => !g || hasTag(t, g)); };
// Người đang chọn không có việc nào ở màn hình này: nói rõ và cho mở cả nhóm ngay tại đó, để không tưởng là app trống.
const showAll = () => `<button id="all" data-act="who" data-id="">${icon('users')}Show everyone</button>`;
export const alone = (list, what = 'tasks') => {
  const m = store.get('members', ui.member), g = tagNow(); if ((!m && !g) || list.length || !store.all('tasks').length) return '';
  return `<p class="alone"><span>${!m ? 'There are' : m.id === store.me ? 'You have' : `${esc(called(m))} has`} no ${what} ${g ? `with the tag ${tagPill(g)}` : 'yet.'}</span>${m ? showAll() : ''}${g ? `<button id="untag" data-act="by-tag" data-n="${esc(g)}">${icon('close')}Clear the tag</button>` : ''}</p>`;
};

// Vài người hay được giao việc nhất hiện sẵn, mình đứng đầu, còn lại nằm sau nút More. keep: người đang được chọn, luôn hiện.
export function team(limit, keep) {
  const n = {}; for (const t of store.all('tasks')) n[t.memberId] = (n[t.memberId] ?? 0) + 1;
  const all = store.all('members').sort((a, b) => (b.id === store.me) - (a.id === store.me) || a.name.localeCompare(b.name, 'vi')), first = (m) => (m.id === store.me ? 2 : m.id === keep ? 1 : 0);
  const top = new Set(all.length > limit + 1 ? [...all].sort((a, b) => first(b) - first(a) || (n[b.id] ?? 0) - (n[a.id] ?? 0)).slice(0, limit) : all);
  return [all.filter((m) => top.has(m)), all.filter((m) => !top.has(m))];
}
const label = (m) => (m.id === store.me ? `${called(m)} (me)` : called(m));
// Tên dài viết gọn kiểu N.V. Long để nút người vừa nửa hàng; tên đủ nằm trong chú thích và cho trình đọc màn hình. Tên có ngoặc thì phần ngoài ngoặc đã là tên gọn.
export const short = (m) => { const n = called(m), w = n.split(' '); return n !== m.name || /[(（]/.test(n) || n.length <= 11 || w.length < 2 ? n : `${w.slice(0, -1).map((x) => [...x][0].toLocaleUpperCase('vi')).join('.')}. ${w.at(-1)}`; };
// Tên trên thanh chọn người: chỉ phần ngoài ngoặc, tên mình không viết tắt.
export const nick = (m) => (m.id === store.me ? called(m) : short(m));
// Ô Assignee trong form: options hiện sẵn, more hiện khi bấm More.
function assignees(keep, blank) {
  const [top, rest] = team(5, keep), pair = (m) => [m.id, label(m)];
  return { options: [...(keep && !store.get('members', keep) ? [[keep, 'Former member']] : []), ...top.map(pair), ...(blank ? [['', 'Unassigned']] : [])], more: rest.map(pair) };
}

/* ---------- Các lựa chọn của từng màn hình. Màn hình lớn: app.js chuyển khối .options sang thanh bên trái ---------- */
export const head = (title, ...groups) => `<div class="bar"><h2>${title}</h2>${seek()}<label class="sw sum"><input type="checkbox" role="switch" id="brief" data-change="brief"${isBrief() ? ' checked' : ''}><i aria-hidden="true"></i><span>Summary</span></label></div><div class="options" role="group" aria-label="Options">${groups.join('')}</div>`;
export const group = (name, title, body, side = '') => `<section class="opt o-${name}"><h3>${title}${side}</h3>${body}</section>`;
const nowButton = (away) => `<button id="opt-now" class="tonow${away ? ' away' : ''}" data-act="now">${icon('today')}Today</button>`;
export function peopleGroup(limit = 9) {
  const [top, rest] = team(limit, ui.member), one = (id, html, name = '') => `<button id="opt-m-${esc(id || 'all')}"${name ? ` title="${esc(name)}" aria-label="${esc(name)}"` : ''} data-act="who" data-id="${esc(id)}" aria-pressed="${ui.member === id}">${html}</button>`;
  return group('people', 'People', `<div class="faces">${one('', `<span class="av sm t-slate" aria-hidden="true">${icon('users')}</span><span>Everyone</span>`)}${[...top, ...(ui.everyone ? rest : [])].map((m) => one(m.id, `${avatar(m, true)}<span>${esc(nick(m))}</span>`, m.id === store.me ? `${m.name}, you` : nick(m) === m.name ? '' : m.name)).join('')}${rest.length ? `<button id="opt-more" class="more" data-act="everyone">${ui.everyone ? 'Show fewer' : `+${rest.length} more`}</button>` : ''}</div>`);
}
// Lọc theo thẻ: các thẻ có trong việc của người đang chọn, dùng nhiều đứng trước, kèm số việc. Bấm lần nữa thì bỏ lọc.
export function tagGroup(limit = 6) {
  const on = tagKey(tagNow()), all = tagUse(store.all('tasks'), (t) => !ui.member || t.memberId === ui.member), list = all.filter((x) => x.n || x.key === on); if (!all.length) return '';
  const few = list.length > limit + 1 ? list.slice(0, limit) : list, now = list.find((x) => x.key === on), show = ui.tags ? list : now && !few.includes(now) ? [...few.slice(0, -1), now] : few;
  return group('tags', 'Tags', list.length ? `<div class="tagset">${show.map((x) => `<button id="opt-g-${esc(encodeURIComponent(x.key))}" class="${tagTone(x.name)}" data-act="by-tag" data-n="${esc(x.name)}" aria-pressed="${x.key === on}" aria-label="Tag ${esc(x.name)}, ${x.n} task${x.n === 1 ? '' : 's'}" title="${esc(x.name)}"><span class="hash">${esc(x.name)}</span><b>${x.n}</b></button>`).join('')}${list.length > few.length ? `<button id="opt-tags" class="more" data-act="tags">${ui.tags ? 'Show fewer' : `+${list.length - show.length} more`}</button>` : ''}</div>` : '<p class="muted">No tags on these tasks.</p>');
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
// Ô link tìm luôn được tài liệu trong Library theo tên.
const linksField = (v) => ({ name: 'links', label: 'Links to files or reports', type: 'links', value: v, find: hasNew() && store.all('library').length ? (q) => docsLike(q, store.all('library')) : null });
const tagsField = (v) => ({ name: 'tags', label: 'Tags', type: 'tags', value: v, use: tagUse(store.all('tasks')) });
const noteField = (v) => ({ name: 'note', label: 'Notes', type: 'area', value: v, rows: 2 });
// Lý do kẹt chỉ đi cùng trạng thái Blocked: việc hết kẹt thì bỏ lý do cũ. Bản schema.sql cũ không cho Member ghi mục này.
const withReason = (t, why) => { const b = t.status === 'blocked' ? why ?? t.blocker ?? '' : ''; return !hasExtras() || b === (t.blocker ?? '') ? t : { ...t, blocker: b }; };
const reason = (t) => (t.status === 'blocked' && t.blocker ? `<p class="stuck">${icon('alert')}<span>${esc(t.blocker)}</span></p>` : '');
const flags = (t) => [t.priority === 'high' ? ['t-butter', 'High priority', 'flag'] : 0, t.important === 'high' ? ['t-lilac', 'Important', 'star'] : 0].filter(Boolean).map(([tone, l, ic]) => pill(`${tone} mark`, l, ic)).join('');

// Lưu một việc mới. Member giao cho người khác thì việc đứng tên mình cho tới khi người đó nhận. subs: danh sách việc nhỏ lấy từ form.
export async function createTask({ subs, status = 'todo', ...v }, id = newId('t')) {
  if (!v.tags?.length || !hasTags()) delete v.tags;
  const at = now(), t = { id, status, progress: status === 'done' ? 100 : 0, start: v.start, end: v.end, memberId: store.me };
  const all = isManager() ? { ...t, ...v } : askFor(t, v, store.me, at), list = JSON.parse(subs || '[]');
  await store.save('tasks', list.length ? fromSubs({ ...all, ...takeSubs(all, list, store.me, at, isManager()) }) : all); visit(id); return id;
}
// Việc giao cho người khác có thể không hiện ở màn hình đang lọc theo mình, nên câu báo nói rõ việc đó của ai.
export const created = (memberId, text = 'Task created') => { const m = store.get('members', memberId); return memberId === store.me ? text : !isManager() ? `${text}. Waiting for ${who(memberId)} to accept` : `${text} ${m ? `for ${called(m)}` : 'without an assignee'}`; };
// Tạo nhanh: chỉ cần gõ tên. Mọi mục khác đã có sẵn lựa chọn mặc định, bấm để đổi. p: thuộc tính có sẵn khi mở từ nút (+).
export function newTask(p = {}) {
  const id = newId('t'), day = today(), lock = !isManager(), memberId = p.memberId ?? store.me;
  const f = form({
    title: 'New task', saveLabel: 'Create task', done: (v) => created(v.memberId), wide: true,
    fields: [
      { name: 'title', label: 'Task name', value: p.title ?? '', required: true, auto: 'off', names: usedNames() },
      { name: 'memberId', label: 'Assignee', type: 'person', ...assignees(memberId, !lock), value: memberId, hint: lock ? HANDOVER : '' },
      { type: 'dates', label: 'Start date', label2: DUE, start: p.start ?? day, end: p.end ?? addDays(day, 1) },
      priorityField(p.priority), importantField(p.important), ...(hasTags() ? [tagsField(p.tags)] : []), ...(hasNew() ? [subsField({ memberId }, lock)] : []), linksField([]), noteField(''),
    ],
    check: checkTask,
    onSave: ({ links, tags, ...v }) => createTask({ ...v, tags: JSON.parse(tags || '[]'), links: splitLinks(links), status: p.status }, id),
  });
  if (lock) { const show = () => { f.querySelector('#h-memberId').hidden = f.elements.memberId.value === store.me; }; f.addEventListener('change', show); show(); }
}
const checkTask = (v) => (v.end < v.start ? 'The due date must be on or after the start date.' : linkProblem(v.links));

// draft: tên việc nhỏ đang gõ dở ở nút (+), điền sẵn vào ô thêm việc nhỏ.
export function editTask(id, draft) {
  const t = store.get('tasks', id); if (!t) return; visit(id);
  // Việc của mình: Member sửa ngay được tên, ưu tiên, tiến độ, ghi chú, link. Đổi ngày, giao người khác, xóa thì gửi yêu cầu. Việc của người khác thì chỉ xem.
  const tag = tagFor('tasks', t.id), view = !canUpdate(t), ask = !isManager(), lock = view || (ask && !hasRequests()), asks = Object.entries(t.asks ?? {});
  const only = (off, field, html) => (off ? { label: field.label, half: field.half, name: field.name, fixed: html } : field), [k, n] = subCount(t);
  const tags = tagsOf(t), noTags = lock || !hasTags();
  const subs = !hasNew() || lock && !n ? [] : lock ? [{ type: 'html', html: `<div class="fld"><span class="lab">Sub tasks <output>${k}/${n}</output></span>${subList(t, 'dk')}</div>` }] : [subsField(t, ask)];
  // Member giao việc nhỏ cho người khác thì cũng là một yêu cầu.
  const gives = (list) => JSON.parse(list || '[]').some((s) => !s.to && s.memberId && s.memberId !== store.me && s.memberId !== subsOf(t).find((x) => x.id === s.id)?.memberId);
  const f = form({
    title: view ? 'Task details' : 'Edit task', wide: true, side: diary(t), done: (v) => (ask && !lock && (v.start !== t.start || v.end !== t.end || v.memberId !== t.memberId || gives(v.subs)) ? 'Saved. Your request was sent for approval' : 'Saved'),
    fields: [
      ...(asks.length ? [{ type: 'html', html: `<div class="warn">${asks.map(([kind, a]) => `<p>${icon('clock')}<span>Waiting for approval: ${esc(describe(t, kind, a))}</span></p>`).join('')}</div>` }] : []),
      only(lock, { name: 'title', label: 'Task name', value: t.title, required: true, auto: 'off', names: usedNames() }, esc(t.title)),
      only(lock, { name: 'memberId', label: 'Assignee', type: 'person', ...assignees(t.memberId, !ask || !t.memberId), value: t.memberId, hint: ask ? HANDOVER : '' }, avatar(store.get('members', t.memberId), true) + esc(who(t.memberId))),
      ...(lock ? [{ name: 'start', label: 'Start date', half: true, fixed: esc(dmy(t.start)) }, { name: 'end', label: DUE, half: true, fixed: esc(dmy(t.end)) }] : [{ type: 'dates', label: 'Start date', label2: DUE, start: t.start, end: t.end }]),
      ...(ask && !lock ? [{ type: 'html', html: '<div class="why" hidden><p class="tip">A supervisor or an admin must approve new dates. The current dates stay until then.</p>' }, { name: 'why', label: 'Reason for the new dates (optional)', value: '' }, { type: 'html', html: '</div>' }] : []),
      only(lock, priorityField(t.priority), nameOf(PRIORITIES, levelOf(PRIORITIES, t.priority))), only(lock || !hasExtras(), importantField(t.important), nameOf(IMPORTANCE, levelOf(IMPORTANCE, t.important))),
      ...(noTags && !tags.length ? [] : [only(noTags, tagsField(tags), `<span class="tags">${tags.map(tagPill).join('')}</span>`)]),
      ...subs,
      only(view, { name: 'progress', label: 'Progress', type: 'progress', value: t.progress }, `<div class="${esc(t.status)}">${meter(t.progress)}</div>`),
      ...(!view ? [{ type: 'blocked', value: t.status === 'blocked', reason: t.blocker, why: hasExtras() }] : t.status === 'blocked' ? [{ name: 'blocked', label: 'Blocked, needs help', fixed: esc(t.blocker || 'No reason given') }] : []),
      only(view, linksField(t.links), linkList(t.links) || 'No links'), only(view, noteField(t.note), esc(t.note) || 'No notes'),
    ],
    check: checkTask,
    onSave: view ? null : async ({ progress, blocked, blocker, links, subs, tags: marks, ...rest }, force) => {
      let cur = t; if (force && ask) { await store.refresh(); cur = store.get('tasks', t.id) ?? t; } // ghi đè nhưng không kéo lùi phần đã được duyệt
      const v = { ...(lock ? { note: rest.note } : rest), links: splitLinks(links) }, list = noTags ? null : JSON.parse(marks || '[]'); if (list && (list.length || cur.tags)) v.tags = list;
      const next = lock ? { ...cur, ...v } : ask ? askFor({ ...cur, start: t.start, end: t.end, memberId: t.memberId }, v, store.me, now()) : settle(cur, v);
      if (ask) Object.assign(next, { start: cur.start, end: cur.end, memberId: cur.memberId });
      if (subs !== undefined) Object.assign(next, takeSubs(next, JSON.parse(subs), store.me, now(), !ask));
      return store.save('tasks', withReason(applyProgress({ ...next, status: num(progress) === 0 && num(t.progress) === 0 && t.status === 'todo' ? 'todo' : t.status === 'blocked' ? 'doing' : t.status }, progress, blocked), blocker), tag(force));
    },
    onDelete: lock || (ask && t.asks?.remove) ? null : ask ? () => store.save('tasks', { ...t, asks: { ...t.asks, remove: { by: store.me, at: now() } } }, tag()) : () => store.remove('tasks', t.id, tag()),
    ...(ask ? { del: ['Ask to delete', 'Click again to send', 'Request sent. A supervisor or an admin will decide'] } : {}),
  });
  if (ask && !lock) f.addEventListener('change', () => {
    f.querySelector('.why').hidden = f.elements.end.value === t.end && f.elements.start.value === t.start;
    f.querySelector('#h-memberId').hidden = f.elements.memberId.value === t.memberId;
  });
  // Việc của người khác: vẫn đánh dấu được việc nhỏ giao cho mình, lưu ngay không cần bấm Save.
  if (lock && n) f.addEventListener('change', async (e) => { const { change, id: of, n: sub } = e.target.dataset; if (change !== 'tick') return; await tick(of, sub, e.target.checked); editTask(id); document.getElementById(e.target.id)?.focus(); });
  if (draft !== undefined && f.elements.subs) { const x = f.querySelector('#f-sub'); x.value = draft; x.dispatchEvent(new Event('input')); x.focus(); x.scrollIntoView({ block: 'center' }); }
}

// Nhật ký của công việc: ngày nào, ai làm gì, vướng gì. Lấy từ các báo cáo nhập ở màn hình Today, mới nhất ở trên.
function diary(t) {
  const list = store.all('updates').filter((u) => u.taskId === t.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!list.length) return '<p class="nodiary">No daily updates yet. Add one from the Today screen.</p>';
  return `<aside class="diary" aria-labelledby="diary-h"><h3 id="diary-h">Daily updates<span>${list.length}</span></h3><ol tabindex="0" aria-labelledby="diary-h">${list.map((u) => { const m = store.get('members', u.memberId), p = clamp(num(u.progress), 0, 100); return `<li class="${u.issue ? 'bad' : ''}"><p class="when"><b>${weekday(u.date)}, ${dmy(u.date)}</b><output>${p}%</output></p><p class="by">${avatar(m, true)}${esc(m?.name ?? 'Former member')}</p>${u.done ? `<p class="did">${esc(u.done)}</p>` : ''}${u.issue ? `<p class="stuck">${icon('alert')}<span>${esc(u.issue)}</span></p>` : ''}${linkList(u.links)}</li>`; }).join('')}</ol></aside>`;
}

/* ---------- Yêu cầu chờ duyệt ---------- */
const range = (t, a) => [a.end !== t.end ? `${DUE.toLowerCase().replace('cp', 'CP')} ${dm(t.end)} to ${dm(a.end)}` : '', a.start !== t.start ? `start date ${dm(t.start)} to ${dm(a.start)}` : ''].filter(Boolean).join(', ') || 'no change to the dates';
const isGive = (kind) => kind === 'assign' || kind.startsWith('sub_'); // giao cả công việc, hoặc giao một việc nhỏ
export const describe = (t, kind, a) => (kind === 'dates' ? range(t, a) : kind === 'remove' ? 'delete this task' : `give ${kind === 'assign' ? 'this task' : `the sub task “${subsOf(t).find((s) => `sub_${s.id}` === kind)?.title ?? ''}”`} to ${a.to === access.memberId ? 'you' : who(a.to)}`);
const requests = () => store.all('tasks').flatMap((t) => Object.entries(t.asks ?? {}).map(([kind, a]) => ({ t, kind, a }))).sort((x, y) => (x.a.at < y.a.at ? -1 : 1));
const forMe = ({ kind, a }) => isManager() || (isGive(kind) && a.to === access.memberId);
export const toDecide = () => requests().filter(forMe);
function requestsPanel() {
  const decide = toDecide(), mine = requests().filter((r) => !forMe(r) && r.t.memberId === access.memberId), since = new Date(Date.now() - 3 * 864e5).toISOString();
  const answers = access.memberId ? store.all('tasks').filter((t) => t.answer?.to === access.memberId && t.answer.by !== access.memberId && t.answer.at > since).sort((a, b) => (a.answer.at < b.answer.at ? 1 : -1)) : [];
  if (!decide.length && !mine.length && !answers.length) return '';
  const row = (t, by, text, more, acts, tone = '') => `<li class="${tone}">${avatar(store.get('members', by), true)}<div><p>${text}</p><small>${more}</small></div><div class="acts">${acts}</div></li>`;
  const task = (t) => `<button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>`;
  const data = ({ t, kind, a }) => `data-id="${esc(t.id)}" data-n="${kind}" data-at="${esc(a.at)}"`;
  const WANT = { dates: 'wants to change the dates of', remove: 'wants to delete', assign: 'wants to hand over' }, DID = { dates: 'the new dates of', remove: 'deleting', assign: 'the handover of' }, SUB = 'a sub task of';
  return `${decide.length ? `<section class="panel asks"><h3>${icon('clock')}Waiting for your approval<span>${decide.length}</span></h3><ul>${decide.map((r) => { const { t, kind, a } = r, own = isGive(kind) && a.to === access.memberId;
    return row(t, a.by, `<b>${esc(who(a.by))}</b> ${WANT[kind] ?? `${WANT.assign} ${SUB}`} ${task(t)}`, `${esc(describe(t, kind, a).replace(/^./, (c) => c.toUpperCase()))}${a.why ? `. Reason: ${esc(a.why)}` : ''}`, `<button data-act="decline" ${data(r)}>${icon('close')}Decline</button><button class="primary" data-act="accept" ${data(r)}>${icon('check')}${own ? 'Accept' : 'Approve'}</button>`); }).join('')}</ul></section>` : ''}
  ${mine.length || answers.length ? `<section class="panel asks"><h3>Your requests</h3><ul>${mine.map((r) => row(r.t, isGive(r.kind) ? r.a.to : r.a.by, task(r.t), `${pill('t-butter', 'Waiting', 'clock')} ${esc(describe(r.t, r.kind, r.a))}`, `<button data-act="withdraw" ${data(r)}>Withdraw</button>`)).join('')}${answers.map((t) => row(t, t.answer.by, task(t), `${t.answer.ok ? pill('t-mint', 'Approved', 'check') : pill('t-rose', 'Declined', 'close')} ${esc(who(t.answer.by))} ${t.answer.ok ? 'approved' : 'declined'} ${DID[t.answer.kind] ?? 'the handover of a sub task in'} this task`, '')).join('')}</ul></section>` : ''}`;
}
const SAID = { dates: ['Dates changed', 'Dates kept'], remove: ['Task deleted', 'Task kept'], assign: ['Task handed over', 'Handover declined'] }, SAID_SUB = ['Sub task handed over', 'Handover declined'];
export const decide = (d, ok) => quick(() => store.decide(d.id, d.n, ok, d.at), (SAID[d.n] ?? SAID_SUB)[ok ? 0 : 1]);
export const withdraw = (d) => { const t = store.get('tasks', d.id); if (!t?.asks?.[d.n]) return; const { [d.n]: _, ...asks } = t.asks; return quick(() => store.save('tasks', { ...t, asks }), 'Request withdrawn'); };

export function dailyUpdate(taskId) {
  const t = store.get('tasks', taskId); if (!t || !canUpdate(t)) return; visit(taskId);
  const day = ui.day, id = `${day}_${t.memberId || 'none'}_${t.id}`, u = store.get('updates', id);
  const tagU = tagFor('updates', id), tagT = tagFor('tasks', t.id);
  // Ghi bù cho ngày cũ thì không kéo lùi tiến độ hiện tại, nên cũng không đụng tới việc nhỏ.
  const newer = store.all('updates').some((x) => x.taskId === t.id && x.date > day), subs = !newer && hasNew() && subsOf(t).length > 0;
  form({
    title: `Update for ${dm(day)}`,
    fields: [
      { type: 'html', html: `<p class="lead">${esc(t.title)}</p>` },
      subs ? { name: 'ids', label: 'Sub tasks done so far', type: 'ticks', subs: t.subs, owner: t.memberId, on: (s) => s.done } : { name: 'progress', label: 'Progress', type: 'progress', value: u?.progress ?? t.progress },
      { name: 'done', label: 'What was done today', type: 'area', value: u?.done, required: true },
      { name: 'issue', label: 'Issues (leave blank if none)', type: 'area', value: u?.issue, rows: 2 },
      linksField(u?.links),
    ],
    check: (v) => linkProblem(v.links),
    onSave: async (v, force) => {
      const base = { ...t, status: t.status === 'blocked' ? 'doing' : t.status }, task = subs ? markSubs(base, v.ids.split(' '), store.me, now(), !!v.issue) : applyProgress(base, v.progress, !!v.issue);
      if (!newer) await store.save('tasks', withReason(task, v.issue.slice(0, 300)), tagT(force));
      await store.save('updates', { id, date: day, taskId: t.id, memberId: t.memberId, done: v.done, issue: v.issue, progress: subs ? task.progress : num(v.progress), links: splitLinks(v.links) }, tagU(force));
    },
  });
}

export const oldDb = () => (oldDatabase() ? `<p class="warn"><b>The database needs an update.</b> Run the latest supabase/schema.sql in the Supabase SQL Editor. Until then, ${!hasRequests() ? 'members cannot create tasks or send requests' : access.schema < 3 ? 'members cannot change Important or write why a task is blocked' : !hasNew() ? 'sub tasks, the Library and notifications stay off' : 'members cannot add tags or change their own name and department'}. Your data is kept.</p>` : '');

/* ---------- Summary: mỗi việc một dòng gồm người, tên, hạn và %. Vạch dưới chạy theo tiến độ ---------- */
const slim = (t, lead, acts, { p = t.progress, day, tag = 'article', more = '', mark = '' } = {}) => {
  const n = clamp(num(p), 0, 100), late = isLate(t, day);
  return `<${tag} class="${tag === 'li' ? '' : 'card '}slim ${esc(t.status)}" data-id="${esc(t.id)}"${more} style="--p:${n}">${lead}<button class="link" data-act="task" data-id="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button><small class="when${late ? ' late' : ''}">${mark}<span class="sr">${late ? 'Overdue since ' : 'Due '}</span>${dm(t.end)}</small><b>${n}%</b>${acts}</${tag}>`;
};
export const addLike = (t) => plus('task', t.id, `Add a task like ${t.title}`);
// flag: ở Eisenhower không có cột Blocked nên thẻ tự báo
export const slimCard = (t, flag) => slim(t, faceOf(store.get('members', t.memberId)), addLike(t), { more: ` data-end="${esc(t.end)}"${canUpdate(t) ? ' data-move' : ''}`, mark: flag === true && t.status === 'blocked' ? `<span title="Blocked">${icon('alert')}<span class="sr">Blocked. </span></span>` : '' });

// Việc nhỏ do người khác giao: hiện trong phần của người giữ, đánh dấu xong tại chỗ. Việc đã xong chỉ hiện trong ngày làm xong.
const givenOn = (day) => store.all('tasks').flatMap((t) => subsOf(t).filter((s) => s.memberId && s.memberId !== t.memberId && (s.done ? s.doneAt && iso(new Date(s.doneAt)) === day : t.start <= day && t.status !== 'done')).map((s) => ({ t, s })));
export function todayView() {
  const day = ui.day, small = isBrief(), ups = store.all('updates').filter((u) => u.date === day), given = givenOn(day);
  const open = store.all('tasks').filter((t) => (t.start <= day && t.status !== 'done') || ups.some((u) => u.taskId === t.id));
  const groups = [...store.all('members').sort((a, b) => (a.id === store.me ? -1 : b.id === store.me ? 1 : a.name.localeCompare(b.name, 'vi'))), { id: '', name: 'Unassigned', role: '' }]
    .map((m) => ({ m, list: open.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === m.id).sort(byEnd), subs: given.filter((x) => x.s.memberId === m.id) })).filter((g) => (g.list.length || g.m.id) && (!ui.member || g.m.id === ui.member));
  // Số liệu ở trên đi theo người đang chọn. Xem một người thì ô đầu đếm số việc đã cập nhật thay cho số người.
  const seen = ui.member ? groups.flatMap((g) => g.list) : open, withWork = groups.filter((g) => g.m.id && g.list.length), sent = withWork.filter((g) => ups.some((u) => u.memberId === g.m.id));
  const late = seen.filter((t) => isLate(t, day)).length, stuck = seen.filter((t) => t.status === 'blocked').length;
  const x = holidayOn(day);
  const update = (t, u, html, cls = '') => (canUpdate(t) ? `<button id="up-${esc(t.id)}" class="${cls}" data-act="update" data-id="${esc(t.id)}"${cls ? ` aria-label="${u ? 'Edit the update for' : 'Update'} ${esc(t.title)}" title="${u ? 'Edit the update' : 'Update'}"` : ''}>${html}</button>` : '');
  const state = (t) => `<span class="st" title="${nameOf(STATUSES, t.status)}">${{ blocked: icon('alert'), done: icon('check') }[t.status] ?? '<i></i>'}<span class="sr">${nameOf(STATUSES, t.status)}</span></span>`;
  const row = (t) => { const u = ups.find((x) => x.taskId === t.id), p = u?.progress ?? t.progress;
    if (small) return slim(t, state(t), update(t, u, icon('edit'), 'plus') + addLike(t), { p, day, tag: 'li' });
    return `<li class="${esc(t.status)}" data-id="${esc(t.id)}"><div class="what"><button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button><small>${pill(t.status, nameOf(STATUSES, t.status))}${flags(t)}<span class="${isLate(t, day) ? 'late' : ''}">${isLate(t, day) ? 'Overdue since ' : 'Due '}${dm(t.end)}</span></small>${tagRow(t)}${subBar(t)}</div>
    ${meter(p)}
    <div class="said">${u ? `${esc(u.done)}${u.issue ? `<em>Issue: ${esc(u.issue)}</em>` : ''}` : '<span class="muted">No update for this day</span>'}${u?.issue && u.issue === t.blocker ? '' : reason(t)}${linkList([...new Set([...(u?.links ?? []), ...(t.links ?? [])])])}</div>
    <div class="rowacts">${update(t, u, u ? 'Edit' : 'Update')}${addLike(t)}</div></li>`; };
  const part = ({ t, s }) => `<li class="given">${subTick(t, s)}<small>${pill('t-lilac', 'Sub task', 'steps')}<span>of <button class="link" data-act="task" data-id="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</button></span>${subNote({ ...s, end: s.end || t.end }, s.memberId)}</small></li>`;
  return `${head(`Daily progress, ${weekday(day)} ${dmy(day)}`, dayGroup(), peopleGroup(4))}
  ${x ? `<p class="holnote">${icon('star')}<span><b>${esc(x.name)}</b>${x.start === x.end ? '' : `, ${dates(x.start, x.end)}`}${x.note ? `. ${esc(x.note)}` : ''}</span></p>` : ''}
  <dl class="figures">${ui.member ? figure('t-lilac', 'edit', 'Tasks updated', `${seen.filter((t) => ups.some((u) => u.taskId === t.id)).length}/${seen.length}`) : figure('t-lilac', 'users', 'People updated', `${sent.length}/${withWork.length}`)}${figure('t-blue', 'list', 'Open tasks', seen.filter((t) => t.status !== 'done').length)}${figure(late ? 't-rose' : 't-mint', late ? 'clock' : 'check', 'Overdue', late)}${figure(stuck ? 't-peach' : 't-mint', stuck ? 'alert' : 'check', 'Blocked', stuck)}</dl>
  ${oldDb()}${requestsPanel()}
  <div class="people">${groups.map(({ m, list, subs }) => `<section class="person"><div class="phead">${avatar(m)}<h3>${esc(m.name)}<small>${esc(m.role)}</small></h3>${m.id && list.length ? (ups.some((u) => u.memberId === m.id) ? pill('t-mint', 'Updated', 'check') : pill('t-slate', 'Not updated', 'clock')) : ''}${plus('who', m.id, m.id ? `Add a task for ${m.name}` : 'Add a task without an assignee')}</div>${list.length || subs.length ? `<ul class="rows">${list.map(row).join('')}${subs.map(part).join('')}</ul>` : `<p class="muted">No open tasks.${ui.member ? ` ${showAll()}` : ''}</p>`}</section>`).join('') || '<p class="empty">No members yet. Add people in Data.</p>'}</div>`;
}

const bigCard = (t) => { const can = canUpdate(t), wait = Object.keys(t.asks ?? {}).length; return `<article class="card" data-id="${esc(t.id)}" data-end="${esc(t.end)}"${can ? ' data-move' : ''}>${flags(t) || wait ? `<p class="flags">${flags(t)}${wait ? pill('t-slate mark', 'Waiting for approval', 'clock') : ''}</p>` : ''}<button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
    <p class="owner">${avatar(store.get('members', t.memberId), true)}<span>${esc(who(t.memberId))}</span>${addLike(t)}</p>${tagRow(t)}${meter(t.progress)}${subBar(t)}${reason(t)}${linkList(t.links)}
    <footer><small class="${isLate(t) ? 'late' : ''}">${isLate(t) ? 'Overdue since ' : 'Due '}${dm(t.end)}</small><select id="st-${esc(t.id)}" data-change="status" data-id="${esc(t.id)}" aria-label="Status of ${esc(t.title)}"${can ? '' : ' disabled'}>${options(STATUSES, t.status)}</select></footer></article>`; };
export function kanbanView() {
  const list = chosen(), card = isBrief() ? slimCard : bigCard;
  return `${head('Kanban', peopleGroup(), tagGroup())}${alone(list)}
  <div class="board">${STATUSES.map(([key, label]) => { const cards = list.filter((t) => t.status === key).sort(byEnd); return `<section class="col ${key}" data-drop="${key}"><h3>${label}<b>${cards.length}</b>${plus('status', key, `Add a task to ${label}`)}</h3><div class="cards" data-keep="${key}">${cards.map(card).join('')}<p class="muted">${isManager() ? 'Drag a card here' : 'No tasks'}</p></div></section>`; }).join('')}</div>`;
}
export const setStatus = async (id, status) => {
  const t = store.get('tasks', id); if (!t || t.status === status) return;
  // Thẻ về chỗ cũ trong lúc hỏi, bấm Cancel thì không có gì thay đổi.
  if (clash(t, status)) { store.dispatchEvent(new Event('change')); askSubs(t, status); return; }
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
  const list = chosen().filter((t) => t.start && t.end), w = dayWidth(), now = today(), small = isBrief();
  const top = head('Gantt', group('zoom', 'Time scale', `<div class="seg">${[['day', 'Day'], ['week', 'Week']].map(([k, l]) => `<button id="opt-z-${k}" data-act="zoom" data-n="${k}" aria-pressed="${ui.zoom === k}">${l}</button>`).join('')}</div>`, nowButton(false)), peopleGroup(), tagGroup());
  if (!list.length) return `${top}${alone(list) || '<p class="empty">No tasks to show yet.</p>'}`;
  const from = monday(list.reduce((m, t) => (t.start < m ? t.start : m), now)), last = list.flatMap((t) => [t.end, ...subsOf(t).map((s) => s.end || '')]).reduce((m, d) => (d > m ? d : m), now);
  const total = Math.min(800, Math.max(diffDays(from, last) + 8, fitDays(), 28)); ui.start = from;
  const days = Array.from({ length: total }, (_, i) => addDays(from, i));
  const months = []; for (const d of days) { const k = d.slice(0, 7); if (months.at(-1)?.k === k) months.at(-1).n++; else months.push({ k, n: 1 }); }
  const groups = people().map(([id, name]) => ({ id, name, list: list.filter((t) => (store.get('members', t.memberId) ? t.memberId : '') === id).sort((a, b) => (a.start < b.start ? -1 : 1)) })).filter((g) => g.list.length);
  // Ngày lễ trong khoảng đang vẽ: tô cả cột và ghi tên ở một hàng riêng, tên được tràn sang phải tới ngày lễ kế tiếp.
  const end = addDays(from, total - 1), off = holidays().filter((x) => x.end >= from && x.start <= end).map((x) => ({ ...x, at: Math.max(0, diffDays(from, x.start)), n: diffDays(x.start < from ? from : x.start, x.end > end ? end : x.end) + 1 }));
  const tip = (x) => esc(`${x.name}, ${dates(x.start, x.end)}${x.note ? `. ${x.note}` : ''}`);
  const dayCell = (d) => { const x = holidayOn(d, off); return `<span class="${isWeekend(d) ? 'we ' : ''}${x ? 'hol ' : ''}${d === now ? 'now' : ''}" style="width:${w}px"${x ? ` title="${tip(x)}"` : ''}><small>${weekday(d)}</small>${d.slice(8)}</span>`; };
  const weekCell = (d) => `<span class="${d === monday(now) ? 'now' : ''}" style="width:${7 * w}px" title="Week ${weekNo(d)}: ${dates(d, addDays(d, 6))}"><b>Week ${weekNo(d)}</b><small>${dm(d)}</small></span>`;
  // Việc nhỏ: mũi tên cạnh tên việc mở ra từng dòng, dấu chấm nằm ở ngày hạn của nó.
  const fold = (t) => { const [k, n] = subCount(t), on = unfolded(t.id); return n && !small ? `<button id="sb-${esc(t.id)}" class="chev" data-act="subs" data-id="${esc(t.id)}" aria-expanded="${on}" aria-label="Sub tasks of ${esc(t.title)}, ${k} of ${n} done" title="${k}/${n} sub tasks">${icon('next')}</button>` : ''; };
  const part = (t, s) => { const d = s.end || t.end, m = s.memberId && s.memberId !== t.memberId ? store.get('members', s.memberId) : null; return `<div class="grow gsub"><div class="gname">${subTick(t, s)}${m ? faceOf(m) : ''}</div><div class="gtrack"><i class="gdue${s.done ? ' did' : d < now ? ' past' : ''}" style="left:${(diffDays(from, d) + .5) * w}px" title="${esc(s.title)}: due ${dm(d)}${s.done ? ', done' : ''}"></i></div></div>`; };
  return `${top}${isManager() ? '<p class="hint">On a computer, drag a bar to reschedule it, or drag its right edge to change the due date.</p>' : ''}<div class="gantt${isManager() ? '' : ' locked'}" id="gantt" style="--w:${w}px;--n:${total};--top:${off.length ? 94 : 68}px"><div class="gin">
  <div class="gshade" aria-hidden="true">${off.map((x) => `<i style="--at:${x.at};--len:${x.n}"></i>`).join('')}</div>
  <div class="grow ghead"><div class="gname"></div><div class="gtrack">${months.map((m) => `<span class="mon" style="width:${m.n * w}px">${m.n * w > 80 ? `<b>${monthYear(m.k)}</b>` : ''}</span>`).join('')}</div></div>
  ${off.length ? `<div class="grow ghead hols"><div class="gname">Holidays</div><div class="gtrack">${off.map((x, i) => `<b title="${tip(x)}" style="left:${x.at * w}px;min-width:${x.n * w}px;max-width:${((off[i + 1]?.at ?? total) - x.at) * w}px">${esc(x.name)}</b>`).join('')}</div></div>` : ''}
  <div class="grow ghead days"><div class="gname">Task</div><div class="gtrack">${days.map((d) => (ui.zoom === 'day' ? dayCell(d) : parse(d).getDay() === 1 ? weekCell(d) : '')).join('')}</div></div>
  ${groups.map((g) => `<div class="grow ggroup"><div class="gname">${avatar(store.get('members', g.id), true)}<span>${esc(g.name)}</span>${plus('who', g.id, g.id ? `Add a task for ${g.name}` : 'Add a task without an assignee')}</div><div class="gtrack"></div></div>${g.list.map((t) => { const x = diffDays(from, t.start), n = Math.max(1, diffDays(t.start, t.end) + 1); return `<div class="grow"><div class="gname">${fold(t)}<button class="link" data-act="task" data-id="${esc(t.id)}" title="${esc([t.title, tagsOf(t).map((x) => `#${x}`).join(' ')].filter(Boolean).join('\n'))}">${esc(t.title)}</button>${addLike(t)}</div><div class="gtrack"><div class="gbar ${esc(t.status)}${isLate(t) ? ' overdue' : ''}" data-id="${esc(t.id)}" title="${esc(t.title)}: ${dm(t.start)} to ${dm(t.end)}, ${num(t.progress)}%" style="left:${x * w}px;width:${n * w - 2}px;--p:${clamp(num(t.progress), 0, 100)}"><i></i><b>${num(t.progress)}%</b><u></u></div></div></div>${!small && unfolded(t.id) ? subsOf(t).map((s) => part(t, s)).join('') : ''}`; }).join('')}`).join('')}
  <div class="gnow" style="--x:${diffDays(from, now)}"></div></div></div>
  <p class="legend"><span class="k doing">In progress</span><span class="k blocked">Blocked</span><span class="k done">Done</span><span class="k todo">To do</span><span class="k overdue">Red outline: overdue</span><span class="k weekend">Weekend</span><span class="k holiday">Holiday</span>${!small && list.some((t) => unfolded(t.id) && subsOf(t).length) ? '<span><i class="gdue"></i>Sub task due</span>' : ''}</p>`;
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
