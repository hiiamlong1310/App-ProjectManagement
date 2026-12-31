import { esc, today, addDays, diffDays, dm, dmy, dates, monthYear, weekday, weekNo, isWeekend, parse, iso, monday, newId, num, clamp, splitLinks } from '../util.js';
import { store } from '../store.js';
import { holidays, holidayOn } from '../holidays.js';
import { STATUSES, PRIORITIES, IMPORTANCE, levelOf, nameOf, isLate, applyProgress, applyStatus, askFor, settle, subsOf, subCount, fromSubs, markSubs, takeSubs, clash } from '../model.js';
import { form, people, options, quick, toast, unsaved, tagFor, pill, meter, figure, avatar, faceOf, plus, subNote, linkList, linkProblem, seek, called, tagPill, tagRow } from '../ui.js';
import { access, isManager, canUpdate, hasRequests, hasExtras, hasNew, hasTags, hasRepeat, oldDatabase } from '../access.js';
import { icon } from '../icons.js';
import { docsLike } from '../tree.js';
import { tagsOf, hasTag, tagUse, tagKey, tagTone } from '../tags.js';
import { EVERY, repeats, turns, chains, setRepeat, sayRule, sayDay } from '../repeat.js';
import { pickDay, spoken } from '../pickers.js';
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
// Chuỗi việc lặp lại mà công việc này thuộc về: { list: mọi lần, mới nhất trước; head: lần đang giữ luật lặp, trống nếu đã dừng }. Tính một lần cho mỗi lần dữ liệu đổi.
let linked = null; store.addEventListener('change', () => { linked = null; });
export const chainOf = (t) => (t?.series ? (linked ??= chains(store.all('tasks'))).get(t.series) : undefined);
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
// Việc lặp lại đã xong nhiều lần chỉ đếm một, như số thẻ đang thấy trên Kanban. Report là nơi thống kê nên đếm đủ.
export function tagGroup(limit = 6) {
  const on = tagKey(tagNow()), shown = ui.tab === 'report' ? null : new Set(lastDone(store.all('tasks').filter((t) => t.series && t.status === 'done')).map(([t]) => t)), all = tagUse(store.all('tasks'), (t) => (!ui.member || t.memberId === ui.member) && (!shown || !t.series || t.status !== 'done' || shown.has(t))), list = all.filter((x) => x.n || x.key === on); if (!all.length) return '';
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
// before: bao nhiêu lần trước đã xong mà không hiện ở đây.
const again = (t, before = 0) => { const r = chainOf(t)?.head?.repeat; return r || before ? ['t-slate', [r ? EVERY.find(([k]) => k === r.every)[2] : '', before ? `${before} done before` : ''].filter(Boolean).join(', '), 'repeat'] : 0; };
const flags = (t, before) => [t.priority === 'high' ? ['t-butter', 'High priority', 'flag'] : 0, t.important === 'high' ? ['t-lilac', 'Important', 'star'] : 0, again(t, before)].filter(Boolean).map(([tone, l, ic]) => pill(`${tone} mark`, l, ic)).join('');

// Lưu một việc mới. Member giao cho người khác thì việc đứng tên mình cho tới khi người đó nhận. subs: danh sách việc nhỏ lấy từ form.
export async function createTask({ subs, repeat, status = 'todo', ...v }, id = newId('t')) {
  if (!v.tags?.length || !hasTags()) delete v.tags;
  const at = now(), t = { id, status, progress: status === 'done' ? 100 : 0, start: v.start, end: v.end, memberId: store.me };
  const one = isManager() ? { ...t, ...v } : askFor(t, v, store.me, at), all = repeat && hasRepeat() ? setRepeat(one, JSON.parse(repeat), today()) : one, list = JSON.parse(subs || '[]');
  await store.save('tasks', list.length ? fromSubs({ ...all, ...takeSubs(all, list, store.me, at, isManager()) }) : all); visit(id); return id;
}
// Việc giao cho người khác có thể không hiện ở màn hình đang lọc theo mình, nên câu báo nói rõ việc đó của ai.
export const created = (memberId, text = 'Task created') => { const m = store.get('members', memberId); return memberId === store.me ? text : !isManager() ? `${text}. Waiting for ${who(memberId)} to accept` : `${text} ${m ? `for ${called(m)}` : 'without an assignee'}`; };
// Ngày của lần kế tiếp, để câu báo sau khi lưu nói rõ khi nào có việc mới. rule: luật lặp dạng JSON lấy từ form.
const nextOne = (t, rule) => { const x = rule && turns(setRepeat(t, JSON.parse(rule), today()), holidays())[0]; return x ? `. Next one: ${sayDay(x.start)}` : ''; };
// Tạo nhanh: chỉ cần gõ tên. Mọi mục khác đã có sẵn lựa chọn mặc định, bấm để đổi. p: thuộc tính có sẵn khi mở từ nút (+).
export function newTask(p = {}) {
  const id = newId('t'), day = today(), lock = !isManager(), memberId = p.memberId ?? store.me;
  const f = form({
    title: 'New task', saveLabel: 'Create task', done: (v) => created(v.memberId) + nextOne({ id, start: v.start }, v.repeat), wide: true,
    fields: [
      { name: 'title', label: 'Task name', value: p.title ?? '', required: true, auto: 'off', names: usedNames() },
      { name: 'memberId', label: 'Assignee', type: 'person', ...assignees(memberId, !lock), value: memberId, hint: lock ? HANDOVER : '' },
      { type: 'dates', label: 'Start date', label2: DUE, start: p.start ?? day, end: p.end ?? addDays(day, 1), repeat: hasRepeat() ? {} : null },
      ...(hasRepeat() ? [{ name: 'repeat', type: 'repeat', fresh: true }] : []),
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
  // Việc lặp lại: bật, sửa, dừng ở việc mới nhất. Mở lần cũ thì chỉ đường tới việc mới nhất.
  const chain = chainOf(t), holder = chain?.head ?? chain?.list[0] ?? t, rule = repeats(t) ? t.repeat : null, turnable = !lock && hasRepeat() && holder.id === t.id, still = () => { const h = chainOf(store.get('tasks', t.id))?.head; return !h || h.id === t.id; };
  const newest = holder.id === t.id ? '' : `<button type="button" class="link" data-turn="${esc(holder.id)}">Open the newest task</button>`, says = chain?.head ? sayRule(chain.head.repeat) : 'Repeating has stopped';
  const repeatNote = turnable || !chain || (!chain.head && !newest) ? [] : [{ type: 'html', html: `<p class="replink">${icon('repeat')}<span>${says}.${newest ? ' This is an earlier task.' : ''}</span>${newest}</p>` }];
  const subs = !hasNew() || lock && !n ? [] : lock ? [{ type: 'html', html: `<div class="fld"><span class="lab">Sub tasks <output>${k}/${n}</output></span>${subList(t, 'dk')}</div>` }] : [subsField(t, ask)];
  // Member giao việc nhỏ cho người khác thì cũng là một yêu cầu.
  const gives = (list) => JSON.parse(list || '[]').some((s) => !s.to && s.memberId && s.memberId !== store.me && s.memberId !== subsOf(t).find((x) => x.id === s.id)?.memberId);
  const f = form({
    title: view ? 'Task details' : 'Edit task', wide: true, side: diary(t), ...(view ? {} : { act: { label: 'Add update', icon: 'edit', say: 'Save or close this form before you add an update.', run: () => dailyUpdate(id, { back: true }) } }), done: (v) => (turnable && !!v.repeat !== !!rule ? (v.repeat ? `Saved${nextOne(t, v.repeat)}` : 'Saved. No new tasks will be created') : ask && !lock && (v.start !== t.start || v.end !== t.end || v.memberId !== t.memberId || gives(v.subs)) ? 'Saved. Your request was sent for approval' : 'Saved'),
    fields: [
      ...(asks.length ? [{ type: 'html', html: `<div class="warn">${asks.map(([kind, a]) => `<p>${icon('clock')}<span>Waiting for approval: ${esc(describe(t, kind, a))}</span></p>`).join('')}</div>` }] : []),
      only(lock, { name: 'title', label: 'Task name', value: t.title, required: true, auto: 'off', names: usedNames() }, esc(t.title)),
      only(lock, { name: 'memberId', label: 'Assignee', type: 'person', ...assignees(t.memberId, !ask || !t.memberId), value: t.memberId, hint: ask ? HANDOVER : '' }, avatar(store.get('members', t.memberId), true) + esc(who(t.memberId))),
      ...(lock ? [{ name: 'start', label: 'Start date', half: true, fixed: esc(dmy(t.start)) }, { name: 'end', label: DUE, half: true, fixed: esc(dmy(t.end)) }] : [{ type: 'dates', label: 'Start date', label2: DUE, start: t.start, end: t.end, repeat: turnable ? { value: !!rule } : null }]), ...(turnable ? [{ name: 'repeat', type: 'repeat', value: rule, task: t }] : []), ...repeatNote,
      ...(ask && !lock ? [{ type: 'html', html: '<div class="why" hidden><p class="tip">A supervisor or an admin must approve new dates. The current dates stay until then.</p>' }, { name: 'why', label: 'Reason for the new dates (optional)', value: '' }, { type: 'html', html: '</div>' }] : []),
      only(lock, priorityField(t.priority), nameOf(PRIORITIES, levelOf(PRIORITIES, t.priority))), only(lock || !hasExtras(), importantField(t.important), nameOf(IMPORTANCE, levelOf(IMPORTANCE, t.important))),
      ...(noTags && !tags.length ? [] : [only(noTags, tagsField(tags), `<span class="tags">${tags.map(tagPill).join('')}</span>`)]),
      ...subs,
      only(view, { name: 'progress', label: 'Progress', type: 'progress', value: t.progress }, `<div class="${esc(t.status)}">${meter(t.progress)}</div>`),
      ...(!view ? [{ type: 'blocked', value: t.status === 'blocked', reason: t.blocker, why: hasExtras() }] : t.status === 'blocked' ? [{ name: 'blocked', label: 'Blocked, needs help', fixed: esc(t.blocker || 'No reason given') }] : []),
      only(view, linksField(t.links), linkList(t.links) || 'No links'), only(view, noteField(t.note), esc(t.note) || 'No notes'),
    ],
    check: checkTask,
    onSave: view ? null : async ({ progress, blocked, blocker, links, subs, tags: marks, repeat, ...rest }, force) => {
      let cur = t; if (force && ask) { await store.refresh(); cur = store.get('tasks', t.id) ?? t; } // ghi đè nhưng không kéo lùi phần đã được duyệt
      const v = { ...(lock ? { note: rest.note } : rest), links: splitLinks(links) }, list = noTags ? null : JSON.parse(marks || '[]'); if (list && (list.length || cur.tags)) v.tags = list;
      let next = lock ? { ...cur, ...v } : ask ? askFor({ ...cur, start: t.start, end: t.end, memberId: t.memberId }, v, store.me, now()) : settle(cur, v);
      if (ask) Object.assign(next, { start: cur.start, end: cur.end, memberId: cur.memberId });
      if (turnable) next = setRepeat(next, repeat && still() ? JSON.parse(repeat) : null, today()); // lần kế tiếp vừa được tạo thì luật lặp đã nằm ở đó
      if (subs !== undefined) Object.assign(next, takeSubs(next, JSON.parse(subs), store.me, now(), !ask));
      return store.save('tasks', withReason(applyProgress({ ...next, status: num(progress) === 0 && num(t.progress) === 0 && t.status === 'todo' ? 'todo' : t.status === 'blocked' ? 'doing' : t.status }, progress, blocked), blocker), tag(force));
    },
    onDelete: lock || (ask && t.asks?.remove) ? null : ask ? () => store.save('tasks', { ...t, asks: { ...t.asks, remove: { by: store.me, at: now() } } }, tag()) : () => store.remove('tasks', t.id, tag()),
    ...(ask ? { del: ['Ask to delete', 'Click again to send', 'Request sent. A supervisor or an admin will decide'] } : rule ? { del: ['Delete', 'Click again to delete and stop repeating', 'Deleted. No new tasks will be created'] } : {}),
  });
  if (ask && !lock) f.addEventListener('change', () => {
    f.querySelector('.why').hidden = f.elements.end.value === t.end && f.elements.start.value === t.start;
    f.querySelector('#h-memberId').hidden = f.elements.memberId.value === t.memberId;
  });
  // Lịch sử của chuỗi: bấm ngày của một lần để mở lần đó, bấm nút cuối để xem các lần cũ hơn.
  f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-turn]'), more = e.target.closest('[data-older]');
    if (b && !unsaved('Save or close this form before you open another task.')) editTask(b.dataset.turn);
    if (more) { const l = f.querySelectorAll('.diary li[hidden]'); l.forEach((x) => { x.hidden = false; }); more.closest('li').remove(); l[0]?.querySelector('button')?.focus(); }
  });
  // Việc của người khác: vẫn đánh dấu được việc nhỏ giao cho mình, lưu ngay không cần bấm Save.
  if (lock && n) f.addEventListener('change', async (e) => { const { change, id: of, n: sub } = e.target.dataset; if (change !== 'tick') return; await tick(of, sub, e.target.checked); editTask(id); document.getElementById(e.target.id)?.focus(); });
  if (draft !== undefined && f.elements.subs) { const x = f.querySelector('#f-sub'); x.value = draft; x.dispatchEvent(new Event('input')); x.focus(); x.scrollIntoView({ block: 'center' }); }
}

// Nhật ký của công việc: ngày nào, ai làm gì, vướng gì. Lấy từ các báo cáo ngày, mới nhất ở trên.
// Việc lặp lại thì gồm báo cáo của mọi lần trong chuỗi, chia theo từng lần.
const TURNS = 12; // số lần hiện sẵn
function diary(t) {
  const all = chainOf(t)?.list ?? [t], many = all.length > 1, of = new Map(all.map((x) => [x.id, []])); let n = 0;
  for (const u of store.all('updates')) if (of.has(u.taskId)) { of.get(u.taskId).push(u); n++; }
  if (!n && !many) return '<p class="nodiary">No daily updates yet.</p>';
  const said = (u, hide, same) => { const m = store.get('members', u.memberId), p = clamp(num(u.progress), 0, 100), by = `class="by">${avatar(m, true)}${esc(m?.name ?? 'Former member')}`; return `<li class="${u.issue ? 'bad' : ''}"${hide}><p class="when">${same ? `<span ${by}</span>` : `<b>${weekday(u.date)}, ${dmy(u.date)}</b>`}<output>${p}%</output></p>${same ? '' : `<p ${by}</p>`}${u.done ? `<p class="did">${esc(u.done)}</p>` : ''}${u.issue ? `<p class="stuck">${icon('alert')}<span>${esc(u.issue)}</span></p>` : ''}${linkList(u.links)}</li>`; };
  const span = (x) => (x.start === x.end ? `${weekday(x.start)}, ${dm(x.start)}` : dates(x.start, x.end));
  const turn = (x, hide) => `<li class="turn${x.id === t.id ? ' here' : ''}"${hide}>${x.id === t.id ? `<b>This task, ${span(x)}</b>` : `<button type="button" class="link" data-turn="${esc(x.id)}" aria-label="Open the task of ${span(x)}">${span(x)}</button>`}${pill(x.status, nameOf(STATUSES, x.status))}</li>`;
  const list = all.map((x, i) => { const hide = i < TURNS || x.id === t.id ? '' : ' hidden'; return (many ? turn(x, hide) : '') + of.get(x.id).sort((a, b) => (a.date < b.date ? 1 : -1)).map((u) => said(u, hide, many && x.start === x.end && u.date === x.start)).join(''); }).join(''), left = all.filter((x, i) => i >= TURNS && x.id !== t.id).length;
  return `<aside class="diary${many ? ' linked' : ''}" aria-labelledby="diary-h"><h3 id="diary-h">Daily updates<span>${n}</span>${many ? `<small>from ${all.length} linked tasks</small>` : ''}</h3><ol tabindex="0" aria-labelledby="diary-h">${list}${left ? `<li class="older"><button type="button" data-older>Show ${left} older task${left === 1 ? '' : 's'}</button></li>` : ''}</ol></aside>`;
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

// Báo cáo ngày. Mở được từ mọi tab: nút Update ở Today, nút Add update trong công việc, hoặc Ctrl + Enter trong khung tìm.
// day: ngày báo cáo, đổi được ngay trong form để ghi bù. back: mở từ form công việc nên xong thì quay lại đó. draft: chữ đang gõ dở khi đổi ngày.
export function dailyUpdate(taskId, { day = ui.tab === 'today' ? ui.day : today(), back = false, draft } = {}) {
  const t = store.get('tasks', taskId); if (!t || !canUpdate(t)) return; visit(taskId);
  const idOn = (d) => `${d}_${t.memberId || 'none'}_${t.id}`, id = idOn(day), u = store.get('updates', id), home = back ? () => editTask(taskId) : undefined;
  const tagU = tagFor('updates', id), tagT = tagFor('tasks', t.id);
  // Ghi bù cho ngày cũ thì không kéo lùi tiến độ hiện tại, nên cũng không đụng tới việc nhỏ.
  const newer = store.all('updates').some((x) => x.taskId === t.id && x.date > day), subs = !newer && hasNew() && subsOf(t).length > 0;
  const f = form({
    title: `Update for ${dm(day)}`, after: home, onCancel: home, cancel: back ? 'Back' : 'Cancel', done: 'Update saved',
    fields: [
      { type: 'html', html: `<p class="lead">${esc(t.title)}</p><div class="fld"><span class="lab" id="l-upday">Day</span><button type="button" class="datebox" id="f-upday" aria-haspopup="dialog" aria-labelledby="l-upday v-upday">${icon('calendar')}<b id="v-upday">${spoken(day)}</b></button></div>` },
      subs ? { name: 'ids', label: 'Sub tasks done so far', type: 'ticks', subs: t.subs, owner: t.memberId, on: (s) => s.done } : { name: 'progress', label: 'Progress', type: 'progress', value: u?.progress ?? t.progress },
      { name: 'done', label: 'What was done', type: 'area', value: u?.done, required: true },
      { name: 'issue', label: 'Issues (leave blank if none)', type: 'area', value: u?.issue, rows: 2 },
      linksField(draft?.links ?? u?.links),
    ],
    check: (v) => linkProblem(v.links),
    onSave: async (v, force) => {
      const base = { ...t, status: t.status === 'blocked' ? 'doing' : t.status }, task = subs ? markSubs(base, v.ids.split(' '), store.me, now(), !!v.issue) : applyProgress(base, v.progress, !!v.issue);
      if (!newer) await store.save('tasks', withReason(task, v.issue.slice(0, 300)), tagT(force));
      await store.save('updates', { id, date: day, taskId: t.id, memberId: t.memberId, done: v.done, issue: v.issue, progress: subs ? task.progress : num(v.progress), links: splitLinks(v.links) }, tagU(force));
    },
  });
  const el = f.elements; if (draft) { el.done.value = draft.done; el.issue.value = draft.issue; if (draft.progress && el.progress) { el.progress.value = draft.progress; el.progress.dispatchEvent(new Event('input', { bubbles: true })); } }
  const was = el.progress?.value;
  if (matchMedia('(pointer: fine)').matches) el.done.focus(); // máy tính: gõ được ngay; điện thoại thì không để bàn phím che form
  f.querySelector('#f-upday').onclick = (e) => pickDay(e.currentTarget, day, (d) => {
    if (d === day) return; if (d > today()) { toast('Choose today or an earlier day'); return; }
    const typed = unsaved(''); if (typed && store.get('updates', idOn(d))) { unsaved(`${dm(d)} already has an update. Save or close this one first.`); return; }
    dailyUpdate(taskId, { day: d, back, draft: typed ? { done: el.done.value, issue: el.issue.value, links: splitLinks(el.links.value), progress: el.progress?.value !== was ? el.progress?.value : draft?.progress } : undefined }); document.getElementById('f-upday')?.focus();
  }, null, { title: 'Which <b>day</b> is this for?', jump: [[today(), 'Today'], [addDays(today(), -1), 'Yesterday']] });
}

export const oldDb = () => (oldDatabase() ? `<p class="warn"><b>The database needs an update.</b> Run the latest supabase/schema.sql in the Supabase SQL Editor. Until then, ${!hasRequests() ? 'members cannot create tasks or send requests' : access.schema < 3 ? 'members cannot change Important or write why a task is blocked' : !hasNew() ? 'sub tasks, the Library and notifications stay off' : access.schema < 5 ? 'members cannot add tags or change their own name and department' : 'tasks cannot repeat and tags cannot be merged'}. Your data is kept.</p>` : '');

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

const bigCard = (t, before = 0) => { const can = canUpdate(t), wait = Object.keys(t.asks ?? {}).length, marks = flags(t, before); return `<article class="card" data-id="${esc(t.id)}" data-end="${esc(t.end)}"${can ? ' data-move' : ''}>${marks || wait ? `<p class="flags">${marks}${wait ? pill('t-slate mark', 'Waiting for approval', 'clock') : ''}</p>` : ''}<button class="link" data-act="task" data-id="${esc(t.id)}">${esc(t.title)}</button>
    <p class="owner">${avatar(store.get('members', t.memberId), true)}<span>${esc(who(t.memberId))}</span>${addLike(t)}</p>${tagRow(t)}${meter(t.progress)}${subBar(t)}${reason(t)}${linkList(t.links)}
    <footer><small class="${isLate(t) ? 'late' : ''}">${isLate(t) ? 'Overdue since ' : 'Due '}${dm(t.end)}</small><select id="st-${esc(t.id)}" data-change="status" data-id="${esc(t.id)}" aria-label="Status of ${esc(t.title)}"${can ? '' : ' disabled'}>${options(STATUSES, t.status)}</select></footer></article>`; };
// Việc lặp lại đã xong nhiều lần thì cột Done chỉ giữ lần gần nhất, các lần trước xem trong lịch sử của nó.
function lastDone(cards) {
  const n = new Map(), at = new Map(); for (const t of cards) if (t.series) { n.set(t.series, (n.get(t.series) ?? 0) + 1); if (!(at.get(t.series)?.start > t.start)) at.set(t.series, t); }
  return cards.filter((t) => !t.series || at.get(t.series) === t).map((t) => [t, t.series ? n.get(t.series) - 1 : 0]);
}
export function kanbanView() {
  const list = chosen(), card = isBrief() ? slimCard : bigCard;
  return `${head('Kanban', peopleGroup(), tagGroup())}${alone(list)}
  <div class="board">${STATUSES.map(([key, label]) => { const all = list.filter((t) => t.status === key).sort(byEnd), cards = key === 'done' ? lastDone(all) : all.map((t) => [t]); return `<section class="col ${key}" data-drop="${key}"><h3>${label}<b>${cards.length}</b>${plus('status', key, `Add a task to ${label}`)}</h3><div class="cards" data-keep="${key}">${cards.map(([t, before]) => card(t, before)).join('')}<p class="muted">${isManager() ? 'Drag a card here' : 'No tasks'}</p></div></section>`; }).join('')}</div>`;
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
  // Các lần của một việc lặp lại nằm chung một hàng, trừ khi hai lần chồng ngày lên nhau. Tên của hàng mở lần mới nhất.
  const lanes = (l) => { const rows = []; for (const t of l) { const r = t.series && rows.find((x) => x[0].series === t.series && x.at(-1).end < t.start); if (r) r.push(t); else rows.push([t]); } return rows; };
  const bar = (t) => { const x = diffDays(from, t.start), n = Math.max(1, diffDays(t.start, t.end) + 1); return `<div class="gbar ${esc(t.status)}${isLate(t) ? ' overdue' : ''}" data-id="${esc(t.id)}" title="${esc(t.title)}: ${dm(t.start)} to ${dm(t.end)}, ${num(t.progress)}%" style="left:${x * w}px;width:${n * w - 2}px;--p:${clamp(num(t.progress), 0, 100)}"><i></i>${n * w > `${num(t.progress)}`.length * 8 + 22 ? `<b>${num(t.progress)}%</b>` : ''}<u></u></div>`; };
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
  ${groups.map((g) => `<div class="grow ggroup"><div class="gname">${avatar(store.get('members', g.id), true)}<span>${esc(g.name)}</span>${plus('who', g.id, g.id ? `Add a task for ${g.name}` : 'Add a task without an assignee')}</div><div class="gtrack"></div></div>${lanes(g.list).map((row) => { const t = row.at(-1), r = chainOf(t)?.head?.repeat; return `<div class="grow"><div class="gname">${fold(t)}<button class="link" data-act="task" data-id="${esc(t.id)}" title="${esc([t.title, r ? sayRule(r) : '', tagsOf(t).map((x) => `#${x}`).join(' ')].filter(Boolean).join('\n'))}">${esc(t.title)}</button>${r ? `<span class="rp" title="${esc(sayRule(r))}">${icon('repeat')}<span class="sr">Repeats</span></span>` : ''}${addLike(t)}</div><div class="gtrack">${row.map(bar).join('')}</div></div>${!small && unfolded(t.id) ? subsOf(t).map((s) => part(t, s)).join('') : ''}`; }).join('')}`).join('')}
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
