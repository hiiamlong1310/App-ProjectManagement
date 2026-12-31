import { esc, newId, today, dates, weekday, diffDays } from '../util.js';
import { store } from '../store.js';
import { holidays, saveHolidays, missingYear, vietnam } from '../holidays.js';
import { workHours, saveHours, usualShift, WEEKDAYS } from '../hours.js';
import { clock, hoursOf, DAY } from '../plan.js';
import { parseShareLink } from '../link.js';
import { folderSupported } from '../adapters/folder.js';
import { form, options, people, tagFor, avatar, pill, message, toast, quick, seek } from '../ui.js';
import { access, isAdmin, isManager, canRename, hasRepeat, hasPlans, ROLES } from '../access.js';
import { tagUse, tagKey, tagTone, addTags, alike, spellings, LONG } from '../tags.js';
import { oldDb, mineFirst } from './tasks.js';
import { nameOf } from '../model.js';
import * as auth from '../auth.js';

const LINK = 'pm-link';
export const savedLink = () => { try { return localStorage.getItem(LINK) ?? ''; } catch { return ''; } };
export const saveLink = (v) => { try { if (v) localStorage.setItem(LINK, v); else localStorage.removeItem(LINK); } catch { /* không lưu được cũng không sao */ } };
export const ui = { link: savedLink(), note: '', waiting: null, accounts: [] };

/* Màn hình Settings khi dùng Supabase: tài khoản của mình, danh sách tài khoản (chỉ admin) và các danh mục. */
const TONE = { admin: 't-lilac', supervisor: 't-blue', member: 't-mint' };
export async function loadAccounts() { ui.accounts = isAdmin() ? await auth.listAccounts() : []; }
// Nút gạt: mở app thì các tab chọn sẵn chính mình hay Everyone.
const mineSwitch = () => `<label class="sw pref t-mint"><input type="checkbox" role="switch" id="mine-first" data-change="mine-first"${mineFirst() ? ' checked' : ''}${store.me ? '' : ' disabled'}><i aria-hidden="true"></i><span>Show my tasks by default<small>Today | Schedule, Kanban, Gantt, Eisenhower and Report open with your name selected instead of Everyone. Saved on this device.</small></span></label>`;
const sorted = (coll) => store.all(coll).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
export function teamView() {
  const p = store.project, me = store.get('members', access.memberId), edit = isManager();
  const chip = (act, x, html) => `<li>${edit ? `<button data-act="${act}" data-id="${esc(x.id)}">${html}</button>` : `<span>${html}</span>`}</li>`;
  const mine = `<section class="panel me">${avatar(me)}<div><h3>${esc(me?.name ?? access.email)}</h3>${me?.role ? `<p>${esc(me.role)}</p>` : ''}<p>${esc(access.email)} ${pill(TONE[access.role], nameOf(ROLES, access.role))}</p></div><p class="acts">${me && canRename() ? '<button data-act="profile">Edit profile</button>' : ''}<button data-act="password">Change password</button><button data-act="signout">Sign out</button></p>${mineSwitch()}</section>`;
  const accounts = isAdmin() ? `<section class="panel accounts"><div class="bar"><h3>Accounts</h3><button class="primary" data-act="account">Add account</button></div>
    <p class="muted">Anyone can create an account from the sign-in screen. ${access.autoApprove ? 'New people get in right away as Member.' : 'New people see nothing until you approve them.'} You can also add someone yourself, and they get a code by email.</p>
    <label class="check"><input type="checkbox" id="auto-approve" data-change="auto-approve"${access.autoApprove ? ' checked' : ''}> Let new people in without approval</label>
    ${access.autoApprove ? '<p class="warn">Anyone on the internet who finds this page can register and read all project data.</p>' : ''}
    ${ui.note ? `<p class="err" role="alert">${esc(ui.note)}</p>` : ''}
    <div class="scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Access level</th><th>Status</th><th aria-label="Actions"></th></tr></thead><tbody>${ui.accounts.map((a) => `<tr><td><button class="link" data-act="account" data-id="${esc(a.email)}">${esc(store.get('members', a.member_id)?.name ?? a.name ?? a.email)}</button></td><td>${esc(a.email)}</td><td>${a.pending || a.email === access.email ? pill(TONE[a.role], nameOf(ROLES, a.role)) : `<div class="seg" role="group" aria-label="Access level of ${esc(a.name ?? a.email)}">${LEVELS.map(([k, l]) => `<button class="${TONE[k]}" data-act="level" data-id="${esc(a.email)}" data-n="${k}" aria-pressed="${a.role === k}">${l}</button>`).join('')}</div>`}</td><td class="nw">${a.pending ? pill('t-peach', 'Waiting', 'clock') : a.active ? (a.joined ? pill('t-mint', 'Active', 'check') : pill('t-butter', 'Invited', 'clock')) : pill('t-slate', 'Turned off')}</td><td class="nw">${a.pending ? `<button class="primary" data-act="approve" data-id="${esc(a.email)}">Approve</button>` : a.active ? `<button data-act="send-code" data-id="${esc(a.email)}">Send code</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <details><summary>What can each access level do?</summary><ul class="levels"><li>${pill(TONE.admin, 'Admin')} Everything, including adding accounts and changing access levels.</li><li>${pill(TONE.supervisor, 'Supervisor')} Tasks, everyone’s schedule, members, tags, working hours, holidays, project details and the Library. Approves requests from members.</li><li>${pill(TONE.member, 'Member')} Sees everything. Changes their own name and department. Creates tasks, plans their own day on Schedule, updates their own tasks and daily reports, and ticks the sub tasks given to them. New dates, deleting and every change to the Library need approval from a Supervisor or Admin. Giving a task or a sub task to someone else needs approval from that person, a Supervisor or an Admin.</li></ul></details></section>` : '';
  const project = `<section class="panel me project"><div><h3>Project</h3><p>${esc(p.name)}</p></div>${edit ? '<p class="acts"><button data-act="project">Rename project</button></p>' : ''}</section>`;
  const rest = `<section class="panel"><h3>Members</h3>${edit ? '<p class="muted">People you can assign tasks to. Everyone with an account is here already. Add someone here if they do not need to sign in.</p>' : ''}<ul class="chips">${sorted('members').map((m) => chip('member', m, `${avatar(m, true)}${esc(m.name)}<small>${esc(m.role)}</small>`)).join('')}</ul>${edit ? '<button data-act="member">Add member</button>' : ''}</section>
  ${tagsPanel()}${edit ? '<section class="panel"><h3>Backup</h3><p>Save all project data as one JSON file. The free database plan has no automatic backup, so do this regularly.</p><button data-act="export">Download backup</button></section>' : ''}`;
  const title = `<div class="bar"><h2>Settings</h2>${seek()}</div>${oldDb()}`;
  return accounts && innerWidth >= 1680 ? `${title}<div class="halves"><div>${accounts}${hoursPanel()}${holidayPanel()}</div><div>${mine}${project}${rest}</div></div>` : title + mine + accounts + project + hoursPanel() + holidayPanel() + rest;
}
/* Giờ làm việc của từng ngày trong tuần: ngoài khung này là tăng ca trên Schedule và Report. Đổi ô nào thì lưu luôn ô đó. */
function hoursPanel() {
  if (!hasPlans()) return '';
  const edit = isManager(), half = Array.from({ length: DAY / 30 + 1 }, (_, i) => i * 30);
  const pick = (i, k, v, list) => `<select id="wh-${k}-${i}" data-change="hours" data-n="${i}" data-id="${k}" aria-label="${WEEKDAYS[i]}, ${k === 'from' ? 'start' : 'end'}">${[...new Set([...list, v])].sort((a, b) => a - b).map((m) => `<option value="${m}"${m === v ? ' selected' : ''}>${clock(m)}</option>`).join('')}</select>`;
  const time = (x, i) => (!x ? '<span class="muted">Day off</span>' : edit ? `<span class="span">${pick(i, 'from', x[0], half.slice(0, -1))}<i aria-hidden="true">–</i>${pick(i, 'to', x[1], half.slice(1))}</span>` : `<span>${hoursOf(...x)}</span>`);
  return `<section class="panel worktime"><h3>Working hours</h3>
    <p class="muted">Planned time outside these hours, on days off and on holidays counts as overtime on Schedule and Report.${edit ? ' Changes are saved right away.' : ''}</p>
    <ul>${workHours().map((x, i) => `<li>${edit ? `<label class="sw t-mint"><input type="checkbox" role="switch" id="wh-on-${i}" data-change="hours" data-n="${i}" data-id="on" aria-label="${WEEKDAYS[i]} is a working day"${x ? ' checked' : ''}><i aria-hidden="true"></i><span>${WEEKDAYS[i]}</span></label>` : `<b>${WEEKDAYS[i]}</b>`}${time(x, i)}</li>`).join('')}</ul></section>`;
}
// Giờ bắt đầu vượt quá giờ kết thúc (hoặc ngược lại) thì dời cả khung, giữ nguyên độ dài.
export function setHours(i, k, el) {
  const days = [...workHours()], [from, to] = days[i] ?? usualShift(), len = to - from, v = Number(el.value);
  days[i] = k === 'on' ? (el.checked ? [from, to] : null) : k === 'from' ? [v, v < to ? to : Math.min(DAY, v + len)] : [v > from ? from : Math.max(0, v - len), v];
  return quick(() => saveHours(days), 'Working hours saved');
}
/* Ngày nghỉ lễ: hiện trên Gantt, tab Today | Schedule và mọi ô chọn ngày. */
function holidayPanel() {
  const edit = isManager(), list = holidays(), now = today(), y = edit && missingYear(now.slice(0, 4)), next = list.find((x) => x.end >= now);
  const row = (x) => { const body = `<span class="hd"><b>${dates(x.start, x.end)}</b><small>${x.start === x.end ? weekday(x.start) : `${weekday(x.start)} – ${weekday(x.end)}`}</small></span><span><b>${esc(x.name)}</b>${x === next ? pill('t-rose', now >= x.start ? 'Now' : 'Next') : ''}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span>`; return `<li class="${x.end < now ? 'past' : ''}">${edit ? `<button data-act="holiday" data-id="${esc(x.id)}">${body}</button>` : `<div>${body}</div>`}</li>`; };
  return `<section class="panel holidays"><div class="bar"><h3>Holidays</h3>${edit ? '<button class="primary" data-act="holiday">Add holiday</button>' : ''}</div>
    <p class="muted">Shown in red on Gantt, the Today | Schedule dates and every calendar. Vietnamese public holidays are filled in already.${edit ? ' Select one to match it to your company’s schedule.' : ''}</p>
    ${[...new Set(list.map((x) => x.start.slice(0, 4)))].map((year) => { const of = list.filter((x) => x.start.startsWith(year)), n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`; return `<details${year >= now.slice(0, 4) ? ' open' : ''}><summary>${year}<small>${n(of.length, 'holiday')}, ${n(of.reduce((sum, x) => sum + diffDays(x.start, x.end) + 1, 0), 'day')}</small></summary><ul>${of.map(row).join('')}</ul></details>`; }).join('') || '<p class="muted">No holidays yet.</p>'}
    ${y ? `<button data-act="holidays-vn" data-n="${y}">Add Vietnamese holidays for ${y}</button>` : ''}</section>`;
}
export function editHoliday(id) {
  const old = holidays().find((x) => x.id === id), x = old ?? { id: newId('h'), name: '', note: '', start: today(), end: today() }, others = (list) => list.filter((o) => o.id !== x.id);
  form({ title: old ? 'Edit holiday' : 'Add holiday', done: old ? 'Saved' : 'Holiday added', saveLabel: old ? 'Save' : 'Add holiday',
    fields: [{ name: 'name', label: 'Name', value: x.name, required: true, auto: 'off' }, { type: 'dates', label: 'First day', label2: 'Last day', start: x.start, end: x.end, ask: ['first day', 'last day'], gap: 0 }, { name: 'note', label: 'Note (optional)', value: x.note, auto: 'off' }],
    onSave: (v, force) => saveHolidays((list) => [...others(list), { ...x, ...v }], force), onDelete: old ? () => saveHolidays(others) : null });
}
export const addVietnam = (year) => quick(() => saveHolidays((list) => [...list, ...vietnam(year)]), `Vietnamese holidays for ${year} added`);
const LEVELS = [...ROLES].reverse();
// Đổi quyền ngay trong bảng. Có hiệu lực ngay ở máy chủ; máy của người đó tự cập nhật trong vòng 5 phút.
export async function setLevel(email, role) {
  const a = ui.accounts.find((x) => x.email === email); if (!a || a.role === role) return;
  ui.note = '';
  try { await store.refresh(); const m = store.get('members', a.member_id), name = m?.name ?? a.name ?? email; // lấy tên mới nhất, vì người đó có thể vừa tự đổi
    await auth.saveAccount({ email, name, title: m?.role ?? '', role, active: a.active }); await changed(); toast(`${name} is now ${nameOf(ROLES, role)}`); } catch (e) { ui.note = message(e); store.dispatchEvent(new Event('change')); }
}
export const waiting = () => ui.accounts.filter((a) => a.pending).length;
const changed = async () => { await loadAccounts(); await store.refresh(); store.dispatchEvent(new Event('change')); };
export async function approve(email) {
  const a = ui.accounts.find((x) => x.email === email); if (!a) return;
  ui.note = '';
  try { await auth.saveAccount({ email, name: a.name || email, title: '', role: 'member', active: true }); await changed(); toast(`${a.name || email} can now sign in as Member`); } catch (e) { ui.note = message(e); store.dispatchEvent(new Event('change')); }
}
export async function setAutoApprove(on) {
  ui.note = '';
  try { await auth.setAutoApprove(on); access.autoApprove = on; toast(on ? 'New people get in right away' : 'New people wait for approval'); } catch (e) { ui.note = message(e); }
  store.dispatchEvent(new Event('change'));
}
export async function sendCode(email) {
  ui.note = '';
  try { await auth.sendCode(email); toast(`Code sent to ${email}`); } catch (e) { ui.note = `${email}: ${message(e)}`; store.dispatchEvent(new Event('change')); }
}
export function editAccount(email) {
  const a = ui.accounts.find((x) => x.email === email), m = store.get('members', a?.member_id), self = email === access.email;
  const taken = new Set(ui.accounts.map((x) => x.member_id)), free = sorted('members').filter((x) => !taken.has(x.id)), wait = !!a?.pending;
  form({
    title: wait ? 'Approve account' : a ? 'Edit account' : 'Add account', saveLabel: wait ? 'Approve' : a ? 'Save' : 'Add account', done: wait ? 'Account approved' : a ? 'Saved' : 'Account added',
    fields: [
      ...(a ? [{ type: 'html', html: `<p class="lead">${esc(a.email)}</p>` }] : [{ name: 'email', label: 'Email', type: 'email', value: '', required: true, auto: 'off' }]),
      ...((!a || wait) && free.length ? [{ name: 'memberId', label: 'Person', type: 'select', options: [['', 'New person'], ...free.map((x) => [x.id, x.name])], value: '' }] : []),
      { name: 'name', label: 'Name', value: m?.name ?? a?.name, required: true, half: true }, { name: 'title', label: 'Department or role', value: m?.role, half: true },
      { name: 'role', label: 'Access level', type: 'select', options: [...ROLES].reverse(), value: a?.role ?? 'member', disabled: self },
      ...(wait ? [] : a ? [{ name: 'active', label: 'Account is on. Turn off to block access without losing any data.', type: 'check', value: a.active, disabled: self }] : [{ name: 'send', label: 'Email this person a sign-in code now', type: 'check', value: true }]),
    ],
    onSave: async (v) => {
      const to = (a?.email ?? v.email).toLowerCase();
      // Thêm mới mà email đã có thì sẽ ghi đè quyền cũ, nên dừng lại hỏi.
      if (!a && ui.accounts.some((x) => x.email === to) && !ui.justAdded?.has(to)) throw new Error('This email already has an account. Close this form and select the name in the list to edit it.');
      // Người đó có thể vừa tự đổi tên: ô nào admin không sửa thì lưu giá trị mới nhất.
      await store.refresh(); const now = m && store.get('members', m.id), keep = (mine, was, is) => (now && mine === (was ?? '') ? is ?? '' : mine);
      await auth.saveAccount({ email: to, name: keep(v.name, m?.name, now?.name), title: keep(v.title, m?.role, now?.role), role: v.role, active: a && !wait ? v.active : true, memberId: v.memberId });
      (ui.justAdded ??= new Set()).add(to); await changed();
      if (v.send) await auth.sendCode(to).catch((e) => { throw new Error(`The account was added, but the code was not sent. ${message(e)}`); });
    },
    onDelete: a && !self ? async () => { await auth.removeAccount(a.email); ui.justAdded?.delete(a.email); await changed(); } : null,
  });
  const pick = document.getElementById('f-memberId');
  if (pick) pick.onchange = () => { const x = store.get('members', pick.value); if (x) { document.getElementById('f-name').value = x.name; document.getElementById('f-title').value = x.role ?? ''; } };
}
/* Thẻ: chọn các thẻ cùng nghĩa rồi gộp thành một, hoặc chọn một thẻ để đổi tên, bỏ khỏi mọi việc. Chỉ Supervisor và Admin, vì đổi trên việc của mọi người. */
const chosen = new Set(); // các thẻ đang chọn, dạng tagKey
const plural = (n) => `${n} task${n === 1 ? '' : 's'}`;
function tagsPanel() {
  if (!isManager() || !hasRepeat()) return '';
  const use = tagUse(store.all('tasks')); for (const k of chosen) if (!use.some((x) => x.key === k)) chosen.delete(k);
  const n = chosen.size, same = alike(use).filter((l) => !l.every((x) => chosen.has(x.key))).slice(0, 3), one = use.find((x) => chosen.has(x.key));
  return `<section class="panel tagpanel"><h3>Tags</h3><p class="muted">${use.length ? 'Select tags with the same meaning to merge them, or one tag to rename or remove it.' : 'No tags yet. Add tags in any task, and they show up here.'}</p>
    ${same.length ? `<ul class="alike">${same.map((l) => `<li><span class="tags">${l.map((x) => `<span class="tag ${tagTone(x.name)}"><span>${esc(x.name)}</span></span>`).join('')}</span><span>look alike</span><button data-act="tag-same" data-n="${esc(JSON.stringify(l.map((x) => x.key)))}">${l.length > 2 ? `Select all ${l.length}` : 'Select both'}</button></li>`).join('')}</ul>` : ''}
    ${use.length ? `<div class="tagset">${use.map((x) => `<button id="tag-${esc(encodeURIComponent(x.key))}" class="${tagTone(x.name)}" data-act="pick-tag" data-n="${esc(x.key)}" aria-pressed="${chosen.has(x.key)}" aria-label="Tag ${esc(x.name)}, ${plural(x.n)}" title="${esc(x.name)}"><span class="hash">${esc(x.name)}</span><b>${x.n}</b></button>`).join('')}</div>
    <p class="acts tagacts"><button id="tag-go" class="primary" data-act="merge-tags"${n ? '' : ' disabled'}>${n > 1 ? `Merge ${n} tags` : n ? `Rename or remove “${esc(one.name)}”` : 'Merge tags'}</button>${n ? '<button id="tag-none" data-act="tag-clear">Clear</button>' : ''}</p>` : ''}</section>`;
}
const redraw = () => store.dispatchEvent(new Event('change'));
export const pickTag = (key) => { if (!chosen.delete(key)) chosen.add(key); redraw(); };
export const pickTags = (keys) => { chosen.clear(); keys.forEach((k) => chosen.add(k)); redraw(); document.getElementById(keys.length ? 'tag-go' : `tag-${encodeURIComponent(tagUse(store.all('tasks'))[0]?.key)}`)?.focus({ preventScroll: true }); };
export function editTags() {
  const tasks = store.all('tasks'), use = tagUse(tasks), list = use.filter((x) => chosen.has(x.key)); if (!list.length) return;
  const many = list.length > 1, count = (l) => tasks.filter((t) => t.tags?.some((n) => l.some((x) => x.key === tagKey(n)))).length, names = use.map((x) => x.name);
  // Gõ đúng tên một thẻ khác đang có thì gộp luôn vào thẻ đó, theo cách viết của nó.
  const target = (v) => { const to = addTags([], [v], names)[0] ?? '', other = use.find((x) => x.key === tagKey(to) && !list.includes(x)); return { to: list.some((x) => x.key === tagKey(to)) ? addTags([], [v])[0] : to, other }; };
  const save = async (to, other) => { const all = other ? [...list, other] : list; await store.refresh().catch(() => {}); await store.mergeTags(spellings(store.all('tasks'), all.map((x) => x.name)), to); chosen.clear(); redraw(); };
  const f = form({
    title: many ? `Merge ${list.length} tags` : 'Rename or remove tag', saveLabel: many ? 'Merge' : 'Rename', done: (v) => { const { to, other } = target(v.tag); return many || other ? `Merged into #${to}` : `Renamed to #${to}`; },
    fields: [
      { name: 'tag', label: many ? 'Keep this name' : 'New name', value: list[0].name, required: true, auto: 'off', max: LONG },
      ...(many ? [{ type: 'html', html: `<div class="tagmore" role="group" aria-label="Use one of these names">${list.map((x) => `<button type="button" class="tag ${tagTone(x.name)}" data-name="${esc(x.name)}"><span>${esc(x.name)}</span></button>`).join('')}</div>` }] : []),
      { type: 'html', html: '<p class="tip" id="tag-tip" role="status"></p>' },
    ],
    check: (v) => (!target(v.tag).to ? 'Enter a name for the tag.' : !many && target(v.tag).to === list[0].name && spellings(tasks, [list[0].name]).length < 2 ? 'Type a different name.' : ''),
    onSave: (v) => { const { to, other } = target(v.tag); return save(to, other); },
    onDelete: many ? null : () => save(''), del: ['Remove tag', `Click again to remove it from ${plural(count(list))}`, 'Tag removed'],
  });
  const input = f.elements.tag, tip = f.querySelector('#tag-tip');
  const show = () => { const { to, other } = target(input.value), l = other ? [...list, other] : list; tip.textContent = !many && to === list[0].name ? `Used in ${plural(count(l))}.` : `${other ? `#${other.name} is in use already, so the tags become one. ` : ''}${plural(count(l))} will show ${to ? `#${to}` : 'the new name'}. This cannot be undone.`; f.querySelectorAll('[data-name]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.name === input.value.trim())); };
  input.addEventListener('input', show); f.addEventListener('click', (e) => { const b = e.target.closest('[data-name]'); if (b) { input.value = b.dataset.name; show(); } }); show(); input.select();
}
export function changePassword() {
  form({
    title: 'Change password', saveLabel: 'Change password', done: 'Password changed',
    fields: [{ name: 'old', label: 'Current password', type: 'password', required: true, auto: 'current-password' }, { name: 'next', label: 'New password, at least 8 characters', type: 'password', required: true, auto: 'new-password' }, { name: 'again', label: 'Repeat new password', type: 'password', required: true, auto: 'new-password' }],
    check: (v) => (v.next.length < 8 ? 'The new password needs at least 8 characters.' : v.next !== v.again ? 'The two new passwords do not match.' : ''),
    onSave: async (v) => { await auth.signIn(access.email, v.old).catch((e) => { throw e.code === 'invalid_credentials' ? new Error('The current password is wrong.') : e; }); await auth.setPassword(v.next); },
  });
}

export function dataView(cfg) {
  const demo = store.adapter?.kind === 'demo', p = store.project, parsed = ui.link ? parseShareLink(ui.link) : null, can = folderSupported();
  const people_ = store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return `<div class="bar"><h2>Data</h2>${seek()}</div>
  <p class="state">${demo ? 'You are viewing <b>sample data</b>, stored only in this browser.' : `Connected to <b>${esc(store.adapter?.label)}</b>. All changes are saved to this folder.`}</p>
  ${store.problems.length ? `<div class="warn"><b>${store.problems.length} file(s) could not be read or are duplicated.</b> This usually happens when two people edit at the same time. Open the folder to check: ${store.problems.slice(0, 5).map(esc).join(', ')}</div>` : ''}
  <section class="panel"><h3>Data folder on this computer</h3>
    <p>Choose a folder and allow the app to read and write. It can be any local folder, or one synced by OneDrive so your team shares the same data. No link is needed.</p>
    <p class="acts"><button class="primary" data-act="pick"${can ? '' : ' disabled'}>Choose folder</button>${ui.waiting ? `<button data-act="reconnect">Reopen “${esc(ui.waiting.name)}”</button>` : ''}${demo ? '' : '<button data-act="disconnect">Disconnect</button>'}</p>
    ${can ? '' : '<p class="muted">This needs Chrome or Edge on a computer, with the app open in its own tab. Previews and phones can only use sample data.</p>'}
    ${ui.note ? `<p class="err" role="alert">${esc(ui.note)}</p>` : ''}
    <details${ui.link || cfg.clientId ? ' open' : ''}><summary>Use a SharePoint sharing link (optional)</summary>
    <label><span>Folder sharing link</span><input type="url" id="link" data-change="link" value="${esc(ui.link)}" placeholder="https://company.sharepoint.com/:f:/…" autocomplete="off"></label>
    ${parsed && !parsed.ok ? `<p class="err">${esc(parsed.error)}</p>` : ''}
    ${parsed?.ok ? `<p class="ok">The folder link is valid. <a href="${esc(parsed.url)}" target="_blank" rel="noopener noreferrer">Open folder</a></p>${parsed.personal ? '<p class="warn">This is a personal OneDrive. If that account is locked, the whole team loses the data. Use a folder in a shared site instead.</p>' : ''}` : ''}
    ${cfg.clientId ? `<p><button data-act="graph"${parsed?.ok ? '' : ' disabled'}>Sign in to Microsoft and connect</button></p>` : '<p>Open the link, then select <b>Sync</b> or <b>Add shortcut to OneDrive</b>. The folder will appear in File Explorer, and you can pick it with <b>Choose folder</b> above.</p>'}</details></section>
  <section class="panel two"><div><h3>Who are you?</h3><label><span>Name recorded with your edits</span><select id="me" data-change="me">${options(people('Not selected'), store.me)}</select></label>${mineSwitch()}</div>
  <div><h3>Project</h3><p>${esc(p.name)}</p><button data-act="project">Rename project</button></div></section>
  <section class="panel"><h3>Members</h3><ul class="chips">${people_.map((m) => `<li><button data-act="member" data-id="${esc(m.id)}">${avatar(m, true)}${esc(m.name)}<small>${esc(m.role)}</small></button></li>`).join('')}</ul><button data-act="member">Add member</button></section>
  ${tagsPanel()}${hoursPanel()}${holidayPanel()}
  <section class="panel"><h3>Backup</h3><p>Save all the data currently open as one JSON file.</p><button data-act="export">Download backup</button> ${demo ? '<button data-act="demo-reset">Reset sample data</button>' : ''}</section>`;
}
// own: người dùng tự sửa tên và bộ phận của mình, ai cũng làm được và không cần duyệt.
export function editMember(id, own) {
  const old = store.get('members', id), m = old ?? { id: newId('m'), name: '', role: '' }, tag = tagFor('members', m.id);
  form({ title: own ? 'Edit profile' : old ? 'Edit member' : 'Add member', fields: [{ name: 'name', label: 'Name', value: m.name, required: true, auto: 'off', help: 'You can add a full name in brackets: Minh Tran (Tran Quang Minh). Lists of people then show only Minh Tran.' }, { name: 'role', label: 'Department or role', value: m.role, auto: 'off' }], onSave: (v, f) => store.save('members', { ...m, ...v }, tag(f)), onDelete: old && !own ? () => store.remove('members', m.id, tag()) : null });
}
export function editProject() {
  const p = store.project, tag = tagFor('settings', 'project');
  form({ title: 'Rename project', fields: [{ name: 'name', label: 'Project name', value: p.name, required: true }], onSave: (v, f) => store.save('settings', { ...p, name: v.name }, tag(f)) });
}
