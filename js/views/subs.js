// Việc nhỏ (sub task) trên các màn hình: thanh "4/5 sub tasks" bấm để mở danh sách, đánh dấu xong ngay tại chỗ.
import { esc } from '../util.js';
import { store } from '../store.js';
import { STATUSES, nameOf, subsOf, subCount, tickSub, markSubs } from '../model.js';
import { form, quick, tagFor, tickLabel, subNote, avatar, called } from '../ui.js';
import { canTick } from '../access.js';
import { icon } from '../icons.js';

const shown = new Set(); // các công việc đang mở danh sách, dùng chung cho mọi tab
export const unfolded = (id) => shown.has(id);
export const showSubs = (id, on = !shown.has(id)) => { if (on) shown.add(id); else shown.delete(id); return on; };
const now = () => new Date().toISOString();

// key: phân biệt mã của ô đánh dấu khi cùng một việc nhỏ hiện ở hai nơi (trên màn hình và trong hộp thoại).
export const subTick = (t, s, key = 'tk') => tickLabel(s, `id="${key}-${esc(t.id)}-${esc(s.id)}" data-change="tick" data-id="${esc(t.id)}" data-n="${esc(s.id)}"${s.done ? ' checked' : ''}${canTick(t, s) ? '' : ' disabled'}`);
export const subList = (t, key) => `<ul class="subs">${subsOf(t).map((s) => `<li>${subTick(t, s, key)}${subNote(s, t.memberId, t.asks?.[`sub_${s.id}`]?.to)}</li>`).join('')}</ul>`;
export function subBar(t) {
  const [k, n] = subCount(t), on = unfolded(t.id); if (!n) return '';
  return `<button id="sb-${esc(t.id)}" class="subbar" data-act="subs" data-id="${esc(t.id)}" aria-expanded="${on}">${icon('steps')}<span>${k}/${n} sub task${n === 1 ? '' : 's'}</span>${icon('next')}</button>${on ? subList(t) : ''}`;
}
// Ô nhập việc nhỏ trong form. ask: người dùng phải xin mới giao được cho người khác.
export const subsField = (t, ask) => ({ name: 'subs', label: 'Sub tasks', type: 'subs', subs: t.subs, asks: t.asks, owner: t.memberId, me: store.me, ask, hint: 'The person you chose, a supervisor or an admin must accept first. Until then the sub task stays with you.',
  people: [['', '', ''], ...store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi')).map((m) => [m.id, called(m), avatar(m, true)])] });

export async function tick(id, sub, done) {
  const t = store.get('tasks', id); if (!t) return;
  const next = tickSub(t, sub, done, store.me, now()).status, to = nameOf(STATUSES, next);
  await quick(() => store.tick(id, sub, done), next === t.status ? '' : next === 'done' ? 'All sub tasks are done. The task is now Done' : t.status === 'done' ? `Not every sub task is done. The task is back in ${to}` : '');
}

// Trạng thái mới trái với việc nhỏ, ví dụ kéo sang Done khi còn việc nhỏ chưa xong: hỏi lại bằng danh sách đã đánh dấu sẵn.
const ASK = {
  done: ['Are all sub tasks done?', 'A task is Done when every sub task is ticked.', () => true, (k, n) => k === n],
  todo: ['Start this task again?', 'A task in To do has no sub task ticked.', () => false, (k) => !k],
  doing: ['What is not done yet?', 'Untick the sub tasks that still need work.', (s) => s.done, (k, n) => k < n],
};
ASK.blocked = ASK.doing;
export function askSubs(t, status) {
  const [title, tip, on, fine] = ASK[status], tag = tagFor('tasks', t.id), to = nameOf(STATUSES, status), ids = (v) => v.ids.split(' ').filter(Boolean);
  form({
    title, saveLabel: `Move to ${to}`, done: `Moved to ${to}`,
    fields: [{ type: 'html', html: `<p class="lead">${esc(t.title)}</p>` }, { name: 'ids', label: tip, type: 'ticks', subs: t.subs, owner: t.memberId, on }, ...(status === 'blocked' ? [{ name: 'blocker', label: 'What is blocking it? (optional)', value: '', type: 'area', rows: 2, max: 300 }] : [])],
    check: (v) => (fine(ids(v).length, t.subs.length) ? '' : tip),
    onSave: (v, force) => store.save('tasks', { ...markSubs({ ...(force ? store.get('tasks', t.id) ?? t : t), status }, ids(v), store.me, now()), ...(v.blocker ? { blocker: v.blocker } : {}) }, tag(force)),
  });
}
