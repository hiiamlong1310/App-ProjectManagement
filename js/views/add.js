// Nút (+) thêm nhanh: gõ tên rồi Enter, khung vẫn mở để thêm tiếp. Việc mới nhận sẵn thuộc tính của nơi đặt nút (cột, ô, người) hoặc của công việc được bấm.
import { esc, today, addDays, diffDays, dates, dm, newId } from '../util.js';
import { store } from '../store.js';
import { STATUSES, PRIORITIES, IMPORTANCE, levelOf, nameOf, subsOf, newSub, fromSubs } from '../model.js';
import { avatar, pill, message, toast, flash, tagPill } from '../ui.js';
import { isManager, canUpdate, hasNew, hasTags } from '../access.js';
import { tagsOf } from '../tags.js';
import { icon } from '../icons.js';
import { float, floating, replace, closeFloat } from '../pickers.js';
import { ui, newTask, editTask, createTask, created, tagNow } from './tasks.js';
import { showSubs } from './subs.js';
import { QUADS } from './matrix.js';
import { addDoc, editDoc, docName } from './library.js';

const nameOfPerson = (id) => store.get('members', id)?.name ?? 'Unassigned';
// Thuộc tính của việc mới. Trả về [tiêu đề khung, thuộc tính].
function taskFrom(kind, id) {
  const now = today(), base = { memberId: ui.member || store.me, status: 'todo', start: now, end: addDays(now, 1), priority: 'normal', important: 'low', tags: hasTags() && ui.tab !== 'today' && tagNow() ? [tagNow()] : [] }; // đang lọc theo thẻ thì việc mới có sẵn thẻ đó
  if (kind === 'status') return [`Add to ${nameOf(STATUSES, id)}`, { ...base, status: id, end: id === 'done' ? now : base.end }];
  if (kind === 'quad') { const q = QUADS.find((x) => x.key === id); return [`Add to ${q.name}`, { ...base, priority: q.priority, important: q.important }]; }
  if (kind === 'who') { const day = ui.tab === 'today' ? ui.day : now, next = addDays(day, 1); return [id ? `New task for ${nameOfPerson(id)}` : 'New task without an assignee', { ...base, memberId: id, start: day, end: next > now ? next : now }]; }
  // Giống một công việc: cùng người, ngày, mức ưu tiên và thẻ. Việc gốc đã quá hạn thì giữ số ngày nhưng tính từ hôm nay, để việc mới không trễ ngay khi vừa tạo.
  const t = store.get('tasks', id), old = t.end < now, own = isManager() || t.memberId ? t.memberId : store.me;
  return [`Add next to “${t.title}”`, { ...base, memberId: own, status: t.status === 'doing' ? 'doing' : 'todo', start: old ? now : t.start, end: old ? addDays(now, Math.max(0, diffDays(t.start, t.end))) : t.end, priority: levelOf(PRIORITIES, t.priority), important: levelOf(IMPORTANCE, t.important), tags: hasTags() ? tagsOf(t) : [] }];
}
const facts = (p) => `<span class="fact">${avatar(store.get('members', p.memberId), true)}${esc(nameOfPerson(p.memberId))}</span><span class="fact">${icon('calendar')}${dates(p.start, p.end)}</span>${p.status === 'todo' ? '' : pill(p.status, nameOf(STATUSES, p.status))}${p.priority === 'high' ? pill('t-butter mark', 'High priority', 'flag') : ''}${p.important === 'high' ? pill('t-lilac mark', 'Important', 'star') : ''}${p.tags.map(tagPill).join('')}`;

let from = ''; // mã của nút đang mở khung
export function openAdd(b) {
  const again = from === b.id && floating(document.querySelector('.adder')); closeFloat(); if (again) return;
  const { kind, id } = b.dataset, spot = () => document.getElementById(b.dataset.key ?? b.id), doc = kind === 'doc', t = kind === 'task' ? store.get('tasks', id) : null, [title, preset] = doc ? [id ? `Add under “${store.get('library', id)?.name ?? ''}”` : 'Add to the Library'] : taskFrom(kind, id);
  const both = t && canUpdate(t) && hasNew(), box = document.createElement('form'); from = b.id;
  Object.assign(box, { className: 'float adder', noValidate: true, hidden: true }); box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'add-h');
  box.innerHTML = `<h3 id="add-h">${esc(title)}</h3>${both ? `<div class="duo t-lilac" role="radiogroup" aria-label="What to add">${[['task', 'Similar task'], ['sub', 'Sub task']].map(([v, l], i) => `<label><input type="radio" name="as" value="${v}"${i ? '' : ' checked'}><span>${l}</span></label>`).join('')}</div>` : ''}
    <label class="lab" for="add-name"></label><div class="addrow"><input id="add-name" maxlength="${doc ? 2000 : 200}" autocomplete="off" enterkeyhint="done"><button class="primary">Add</button></div>
    <div class="facts"></div><p class="tip" hidden></p><p class="err" role="alert"></p><button type="button" class="link more-of">More options${icon('next')}</button>`;
  const input = box.querySelector('#add-name'), go = box.querySelector('.primary'), err = box.querySelector('.err'), tip = box.querySelector('.tip'), sub = () => box.elements.as?.value === 'sub';
  const show = () => {
    const one = sub(), wait = doc ? !isManager() : !one && !isManager() && preset.memberId !== store.me;
    box.querySelector('.lab').textContent = doc ? 'Name, or paste a link' : one ? 'Sub task name' : 'Task name';
    box.querySelector('.facts').innerHTML = doc ? '' : one ? `<span class="fact">${icon('steps')}${subsOf(store.get('tasks', id)).length} sub tasks now</span><span class="fact">${icon('calendar')}Due ${dm(t.end)}</span>` : facts(preset);
    const cur = one ? store.get('tasks', id) : null;
    tip.textContent = doc ? 'A supervisor or an admin must approve it before everyone can see it.' : wait ? `${nameOfPerson(preset.memberId)}, a supervisor or an admin must accept first. Until then the task stays with you.` : cur?.status === 'done' ? 'This task is Done. A new sub task moves it back to In progress.' : cur && !subsOf(cur).length && cur.progress > 0 ? `From now on, progress is counted from the sub tasks, so ${cur.progress}% becomes 0%.` : '';
    tip.hidden = !(wait || cur && tip.textContent); replace();
  };
  const save = async (text) => {
    if (doc) { const next = await addDoc(id, text); return [next, isManager() ? 'Added to the Library' : 'Sent for approval']; }
    if (sub()) { const cur = store.get('tasks', id); if (!cur) throw new Error('This task was deleted.'); await store.save('tasks', fromSubs({ ...cur, subs: [...subsOf(cur), newSub(newId('s'), text)] })); showSubs(id, true); store.dispatchEvent(new Event('change')); return [id, 'Sub task added']; }
    return [await createTask({ ...preset, title: text, note: '', links: [] }), created(preset.memberId, 'Task added')];
  };
  // Gõ nhanh nhiều tên liền nhau thì lưu lần lượt. Lưu lỗi thì trả lại tên để không phải gõ lại.
  let line = Promise.resolve(), left = 0; const count = (n) => { left += n; go.textContent = left ? 'Adding…' : 'Add'; };
  box.addEventListener('submit', (e) => {
    e.preventDefault(); const text = input.value.trim(); if (!text) { input.focus(); return; }
    input.value = ''; err.textContent = ''; count(1);
    line = line.then(() => save(text)).then(([next, said]) => { toast(said); const el = document.querySelector(`#view .gbar[data-id="${next}"]`) ?? document.querySelector(`#view [data-id="${next}"]`)?.closest('.card,li,.box'); flash(el); if (sub() || doc) show(); })
      .catch(async (x) => { if (!input.value) input.value = text; err.textContent = message(x); if (x.name === 'ConflictError') await store.refresh().catch(() => {}); }).finally(() => { count(-1); replace(); });
  });
  box.addEventListener('change', (e) => { if (e.target.name === 'as') { show(); input.focus(); } });
  box.querySelector('.more-of').onclick = () => { const text = input.value.trim(); closeFloat(); if (doc) editDoc('', { parent: id, ...docName(text) }); else if (sub()) editTask(id, text); else newTask({ ...preset, title: text }); };
  document.body.append(box); show(); float(spot, box, { back: () => spot()?.focus(), onClose: () => { box.remove(); from = ''; } }); input.focus();
}
