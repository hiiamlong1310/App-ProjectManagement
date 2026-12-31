import { esc, num, clamp, splitLinks, safeLink, dm, newId, today, bare, callName } from './util.js';
import { store } from './store.js';
import { icon } from './icons.js';
import { canCreate, isManager, hasNew } from './access.js';
import { closeFloat, suggest, dateRange, linkBoxes, tagBoxes, fileBox, progressBar, blockedSwitch, personPick, duo, subRows, tickRows, repeatBox, needBox } from './pickers.js';
import { EVERY, DAYS } from './repeat.js';
import { subsOf, newSub } from './model.js';
import { tagsOf, tagTone } from './tags.js';

const $ = (id) => document.getElementById(id);
let toastTimer;
// undo: việc cần làm khi bấm nút Undo trong câu báo. Có nút thì câu báo ở lại lâu hơn, và không tắt khi đang chỉ vào.
export function toast(text, undo) {
  const t = $('toast'), hide = () => { if (undo && t.matches(':hover,:focus-within')) toastTimer = setTimeout(hide, 1500); else t.className = ''; };
  t.textContent = text; if (undo) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Undo'; b.onclick = () => { t.className = ''; undo(); }; t.append(b); }
  t.className = undo ? 'on has' : 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(hide, undo ? 7000 : 3500);
}
export const options = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
export const people = (blank = 'Unassigned') => [['', blank], ...store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi')).map((m) => [m.id, m.name])];

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Cuộn tới rồi nháy viền, để chỉ ra thứ vừa thêm hoặc vừa tìm thấy.
export function flash(el, block = 'nearest') {
  if (!el) return; el.scrollIntoView({ block, inline: block });
  if (!calm()) el.animate([{ boxShadow: '0 0 0 4px var(--ring)' }, { boxShadow: '0 0 0 4px var(--ring)', offset: .35 }, { boxShadow: '0 0 0 4px transparent' }], { duration: 1300, easing: 'ease-out' });
}

// Các mảnh giao diện dùng chung. tone là một lớp màu trong app.css (t-blue, doing, stop...).
export const pill = (tone, label, ic = '') => `<span class="pill ${esc(tone)}">${ic && icon(ic)}${esc(label)}</span>`;
export const meter = (v) => { const p = clamp(num(v), 0, 100); return `<div class="meter" style="--p:${p}"><span><i></i></span><b>${p}%</b></div>`; };
export const figure = (tone, ic, label, value) => `<div class="${tone}"><span class="tile">${icon(ic)}</span><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
const TONES = ['lilac', 'peach', 'blue', 'mint', 'butter', 'rose'];
// Mỗi người giữ một màu cố định tính từ mã, nên không đổi khi thêm bớt người. Chữ bên trong là chữ đầu của tên gọi.
const face = (m) => [m?.id ? TONES[[...m.id].reduce((s, c) => s + c.charCodeAt(0), 0) % TONES.length] : 'slate', [...(m?.id ? callName(m.name) : '')][0]?.toLocaleUpperCase('vi') ?? '?'];
export const avatar = (m, small = false) => { const [tone, letter] = face(m); return `<span class="av${small ? ' sm' : ''} t-${tone}" aria-hidden="true">${esc(letter)}</span>`; };

// Tên ở các chỗ chọn người và chỗ hẹp: bỏ phần trong ngoặc. Bỏ đi mà trùng với người khác thì giữ nguyên để còn phân biệt được.
export const called = (m) => { const n = bare(m.name); return n !== m.name && store.all('members').some((x) => x.id !== m.id && bare(x.name) === n) ? m.name : n; };

// Thẻ của công việc. Trên thẻ công việc thì bấm được: mở khung tìm với đúng thẻ đó.
export const tagPill = (name) => `<span class="tag ${tagTone(name)}"><span>${esc(name)}</span></span>`;
export function tagRow(t, max = 4) {
  const l = tagsOf(t), rest = l.slice(max); if (!l.length) return '';
  return `<p class="tags">${l.slice(0, max).map((n, i) => `<button type="button" id="tg-${esc(t.id)}-${i}" class="tag ${tagTone(n)}" data-act="tag" data-n="${esc(n)}" aria-label="Find tasks with the tag ${esc(n)}" title="Find tasks with this tag"><span>${esc(n)}</span></button>`).join('')}${rest.length ? `<small title="${esc(rest.map((n) => `#${n}`).join(', '))}">+${rest.length}</small>` : ''}</p>`;
}

export const linkList = (links) => { const ok = (Array.isArray(links) ? links : []).map(safeLink).filter(Boolean); return ok.length ? `<span class="links">${ok.map((u) => fileBox(u)).join('')}</span>` : ''; };
export const linkProblem = (text) => (splitLinks(text).every(safeLink) ? '' : 'Each link must start with https:// or http://');

// Nút (+) thêm nhanh. kind: loại nơi đặt nút, id: cột, ô, người, công việc hoặc nhánh được bấm (xem views/add.js). key: để mã không trùng khi một người hiện ở hai biểu đồ.
export const plus = (kind, id, label, key = kind) => (canCreate() && (id || kind !== 'who' || isManager()) ? `<button type="button" id="add-${key}-${esc(id || 'none')}" class="plus" data-act="add" data-kind="${kind}" data-id="${esc(id)}" aria-haspopup="dialog" aria-label="${esc(label)}" title="${esc(label)}">${icon('plus')}</button>` : '');
// Nút tìm nhanh trên hàng tiêu đề của mọi màn hình; khung tìm ở views/search.js.
const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
export const seek = () => `<button type="button" id="find" class="seek" data-act="search" aria-haspopup="dialog" aria-keyshortcuts="${mac ? 'Meta' : 'Control'}+K">${icon('search')}<span>Search<span> tasks${hasNew() ? ' and documents' : ''}</span></span><kbd aria-hidden="true">${mac ? '⌘ K' : 'Ctrl K'}</kbd></button>`;
// Ảnh chữ cái của một người, tên đủ nằm trong chú thích và cho trình đọc màn hình.
export const faceOf = (m, none = 'Unassigned') => `<span class="fa" title="${esc(m?.name ?? none)}">${avatar(m, true)}<span class="sr">${esc(m?.name ?? none)}</span></span>`;
// Một việc nhỏ: ô đánh dấu kèm tên, rồi hạn riêng và người giữ (nếu khác người phụ trách). to: người đang được xin giao mà chưa trả lời.
export const tickLabel = (s, attr) => `<label class="tick"><input type="checkbox" ${attr}><span>${esc(s.title)}</span></label>`;
export function subNote(s, owner, to) {
  const m = s.memberId && s.memberId !== owner ? store.get('members', s.memberId) : null, late = !s.done && s.end && s.end < today();
  return m || s.end || to ? `<span class="subnote">${s.end ? `<small class="${late ? 'late' : ''}"><span class="sr">${late ? 'Overdue since ' : 'Due '}</span>${dm(s.end)}</small>` : ''}${to ? `<span class="fa wait" title="Waiting for ${esc(store.get('members', to)?.name ?? 'approval')}">${icon('clock')}<span class="sr">Waiting for approval</span></span>` : m ? faceOf(m) : ''}</span>` : '';
}

/* Các ô riêng của form công việc; phần tương tác ở pickers.js. */
const wrap = (f, body, cls = '', attr = '') => `<div class="fld${cls && ` ${cls}`}${f.half ? ' half' : ''}"${attr}><span class="lab" id="l-${f.name}">${esc(f.label)}</span>${body}</div>`;
const KIT = {
  person: [(f) => { const chip = (hide) => ([v, l]) => { const m = store.get('members', v); return `<label class="who"${hide ? ' hidden' : ''}><input type="radio" name="${f.name}" value="${esc(v)}"${v === String(f.value ?? '') ? ' checked' : ''}><span${m && !l.startsWith(m.name) ? ` title="${esc(m.name)}"` : ''}>${avatar(m, true)}${esc(l)}</span></label>`; };
    return `<div class="fld" role="radiogroup" aria-labelledby="l-${f.name}"><span class="lab" id="l-${f.name}">${esc(f.label)}</span><div class="whos">${f.options.map(chip()).join('')}${f.more.map(chip(true)).join('')}${f.more.length ? `<button type="button" class="more">+${f.more.length} more</button>` : ''}</div>${f.hint ? `<p class="tip" id="h-${f.name}" hidden>${esc(f.hint)}</p>` : ''}</div>`; }, personPick],
  dates: [(f) => `<div class="fld dates" data-gap="${f.gap ?? 1}" data-first="${esc(f.ask?.[0] ?? 'start date')}" data-last="${esc(f.ask?.[1] ?? 'due date (CP)')}"><div class="pair">${[['start', f.label], ['end', f.label2]].map(([k, l]) => `<div><span class="lab" id="l-${k}">${esc(l)}</span><button type="button" class="datebox" data-part="${k}" aria-haspopup="dialog" aria-expanded="false" aria-labelledby="l-${k} v-${k}">${icon('calendar')}<b id="v-${k}"></b></button><input type="hidden" name="${k}" value="${esc(f[k])}"></div>`).join('')}${f.repeat ? `<label class="sw rep t-blue"><span>${icon('repeat')}Repeat</span><input type="checkbox" role="switch" id="f-again"${f.repeat.value ? ' checked' : ''} aria-controls="rep-more"><i aria-hidden="true"></i></label>` : ''}</div><div class="cal float" role="dialog" aria-label="Choose dates" hidden></div></div>`, dateRange],
  // Lặp lại: nút gạt nằm cạnh ô Due date, bật lên thì phần chọn hiện ngay bên dưới. Giá trị là luật lặp dạng JSON, trống là không lặp.
  repeat: [() => `<div class="fld again t-blue" role="group" aria-label="Repeat"><input type="hidden" name="repeat"><div class="reveal"><div id="rep-more"><div class="seg">${EVERY.map(([k, l]) => `<label><input type="radio" name="every" value="${k}"><span>${l}</span></label>`).join('')}</div>
    <div class="ondays" data-for="week" role="group" aria-label="Days of the week">${DAYS.map((l, i) => `<label><input type="checkbox" value="${i + 1}"><span>${l}</span></label>`).join('')}</div>
    <div class="reprow"><label data-for="month"><span>On day</span><select id="f-onday">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></label><label><span>Due</span><select id="f-len"></select></label><label class="check"><input type="checkbox" id="f-work"><span></span></label></div>
    <p class="nexts" role="status"></p></div></div></div>`, repeatBox],
  // Thời gian cần để làm xong, tính bằng phút. Trống là chưa ghi.
  need: [(f) => `<div class="fld needbox" role="group" aria-labelledby="l-${f.name}"><span class="lab" id="l-${f.name}">${esc(f.label)}</span><input type="hidden" name="${f.name}" value="${num(f.value) || ''}"><div class="lens"></div></div>`, needBox],
  duo: [(f) => wrap(f, `<div class="duo t-${f.tone}">${f.options.map(([v, l], i) => `<label><input type="radio" name="${f.name}" value="${v}"${v === f.value ? ' checked' : ''}><span>${i ? icon(f.icon) : ''}${esc(l)}</span></label>`).join('')}</div>`, '', ` role="radiogroup" aria-labelledby="l-${f.name}"`), duo],
  progress: [(f) => `<div class="fld prog"><label class="lab" for="f-${f.name}">${esc(f.label)}</label><output>${num(f.value)}%</output><div class="rail"><span><i></i></span><input type="range" id="f-${f.name}" name="${f.name}" min="0" max="100" step="5" value="${num(f.value)}"></div><div class="marks">${[0, 25, 50, 75, 100].map((v) => `<button type="button" tabindex="-1" style="--at:${v}" data-v="${v}" aria-label="Set progress to ${v}%">${v}%</button>`).join('')}</div></div>`, progressBar],
  blocked: [(f) => `<div class="fld stuckbox t-peach"><label class="sw"><input type="checkbox" role="switch" id="f-blocked" name="blocked"${f.value ? ' checked' : ''}><i aria-hidden="true"></i><span>${icon('alert')}Blocked, needs help</span></label><small hidden>A task at 100% is done, so it cannot be blocked.</small>${f.why ? `<div class="reveal"><div><label><span>What is blocking it? (optional)</span><input id="f-blocker" name="blocker" value="${esc(f.reason)}" maxlength="300" placeholder="For example: waiting for parts" autocomplete="off"></label></div></div>` : ''}</div>`, (box, f) => blockedSwitch(box, f.elements.progress)],
  // Việc nhỏ. people: [mã, tên, ảnh]; asks: yêu cầu giao việc đang chờ; ask: người dùng phải xin mới giao được cho người khác.
  subs: [(f) => `<div class="fld subbox" role="group" aria-labelledby="l-subs"><span class="lab" id="l-subs">${esc(f.label)}<output></output></span><input type="hidden" name="subs"><ul hidden></ul><div class="subadd">${icon('plus')}<input class="entry" id="f-sub" maxlength="200" placeholder="Add a sub task, then press Enter" autocomplete="off" aria-label="Add a sub task"></div><p class="tip" hidden>${esc(f.hint ?? '')}</p></div>`, (box, form, f) => subRows(box, form, { ...f, value: subsOf(f), make: (title) => newSub(newId('s'), title) })],
  ticks: [(f) => `<div class="fld tickbox" role="group" aria-labelledby="l-${f.name}"><span class="lab" id="l-${f.name}">${esc(f.label)}<output></output></span><input type="hidden" name="${f.name}"><ul class="subs">${subsOf(f).map((s) => `<li>${tickLabel(s, `value="${esc(s.id)}"${f.on(s) ? ' checked' : ''}`)}${subNote(s, f.owner)}</li>`).join('')}</ul></div>`, tickRows],
  // Thẻ: gõ tùy ý, thẻ hay dùng hiện sẵn bên dưới để bấm. use: các thẻ đang dùng trong dự án.
  tags: [(f) => `<div class="fld tagbox"><label class="lab" for="f-tag">${esc(f.label)}</label><input type="hidden" name="tags"><div class="files"><input class="entry" id="f-tag" maxlength="200" autocomplete="off" enterkeyhint="enter"></div><div class="tagmore" role="group" aria-label="Tags used before"></div></div>`, tagBoxes],
  links: [(f) => `<div class="fld linkbox"><label class="lab" for="f-link">${esc(f.label)}</label><input type="hidden" name="${f.name}" value="${esc((f.value ?? []).join('\n'))}"><div class="files"><input class="entry" id="f-link" inputmode="url" autocomplete="off" aria-describedby="h-link"></div><p class="tip" id="h-link" role="alert" hidden>This is not a link. Paste an address that starts with https://${f.find ? ', or choose a document from the list' : ''}</p></div>`, linkBoxes],
};
function field(f) {
  if (f.fixed !== undefined) return wrap(f, `<div class="fixed">${f.fixed}</div>`);
  if (KIT[f.type]) return KIT[f.type][0](f);
  const a = `id="f-${f.name}" name="${f.name}"${f.required ? ' required' : ''}${f.disabled ? ' disabled' : ''}${f.auto ? ` autocomplete="${f.auto}"` : ''}`;
  if (f.type === 'html') return f.html;
  if (f.type === 'check') return `<label class="check${f.half ? ' half' : ''}"><input type="checkbox" ${a}${f.value ? ' checked' : ''}> ${esc(f.label)}</label>`;
  let input;
  if (f.type === 'select') input = `<select ${a}>${options(f.options, f.value)}</select>`;
  else if (f.type === 'area') input = `<textarea ${a} rows="${f.rows ?? 3}" maxlength="${f.max ?? 2000}">${esc(f.value)}</textarea>`;
  else input = `<input type="${f.type ?? 'text'}" ${a} value="${esc(f.value)}"${f.type === 'number' ? ` min="${f.min ?? 0}" step="${f.step ?? 1}" inputmode="decimal"` : ` maxlength="${f.max ?? 200}"`}>`;
  if (f.help) return `<div><label><span>${esc(f.label)}</span>${input.replace(' ', ` aria-describedby="h-${f.name}" `)}</label><small class="help" id="h-${f.name}">${esc(f.help)}</small></div>`;
  return `<label class="${f.half ? 'half' : ''}"><span>${esc(f.label)}</span>${input}</label>`;
}
// Đóng khung nổi ngay lúc này: sự kiện close của hộp thoại tới muộn, sẽ đóng nhầm khung vừa mở sau đó.
export function closeDialog() { const dlg = $('dlg'); dlg.onclose = null; closeFloat(); dlg.close(); }
// Form đang mở đã có gì chưa lưu thì nhắc ngay trong form, để mở khung khác không làm mất chữ đang gõ.
let blank = '';
const filled = () => { const f = $('dlg').querySelector('form'); return `${new URLSearchParams(new FormData(f))} ${[...f.querySelectorAll('.entry')].map((x) => x.value.trim())}`; };
export function unsaved(say) {
  if (!$('dlg').open || filled() === blank) return false;
  const err = $('dlg').querySelector('.err'); if (!err.children.length) err.textContent = say; err.scrollIntoView({ block: 'nearest' }); return true;
}
// onSave và onDelete ném lỗi thì form vẫn mở, người dùng không mất nội dung đã nhập.
// act: nút trên hàng tiêu đề { label, icon, say: câu nhắc khi form còn chữ chưa lưu, run }. after: làm gì sau khi lưu xong. onCancel: làm gì sau khi bấm Cancel.
export function form({ title, fields, onSave, onDelete, saveLabel = 'Save', done = 'Saved', check, wide, side = '', cancel = 'Cancel', act, after, onCancel, del = ['Delete', 'Click again to delete', 'Deleted'] }) {
  const dlg = $('dlg'), split = side.startsWith('<aside');
  dlg.className = `${wide ? 'wide' : ''}${split ? ' split' : ''}`;
  dlg.innerHTML = `<form novalidate><div class="top"><h2>${esc(title)}</h2>${split || act ? `<span class="topacts">${split ? `<button type="button" class="tolog">Daily updates${icon('next')}</button>` : ''}${act ? `<button type="button" class="topact">${icon(act.icon)}${esc(act.label)}</button>` : ''}</span>` : ''}</div><div class="fields">${fields.map(field).join('')}</div>${side}<p class="err" role="alert"></p>
    <footer>${onDelete ? `<button type="button" class="danger" data-del>${esc(del[0])}</button>` : ''}<button type="button" data-close>${onSave ? esc(cancel) : 'Close'}</button>${onSave ? `<button class="primary">${esc(saveLabel)}</button>` : ''}</footer></form>`;
  const f = dlg.querySelector('form'), err = f.querySelector('.err');
  fields.forEach((x) => { if (x.names) suggest(f.elements[x.name], x.names); });
  for (const [type, cls] of [['person', '.whos'], ['dates', '.dates'], ['duo', '.duo'], ['progress', '.prog'], ['blocked', '.stuckbox'], ['repeat', '.again'], ['need', '.needbox'], ['links', '.linkbox'], ['tags', '.tagbox'], ['subs', '.subbox'], ['ticks', '.tickbox']]) f.querySelectorAll(cls).forEach((box) => KIT[type][1](box, f, fields.find((x) => x.type === type)));
  const run = async (fn, done, then) => {
    err.textContent = ''; const btns = [...f.querySelectorAll('footer button')]; btns.forEach((b) => { b.disabled = true; });
    try { await fn(); dlg.close(); if (done) toast(done); then?.(); } catch (e) {
      if (e.name === 'ConflictError') conflict(f, run, fn, then); else err.textContent = message(e);
    } finally { btns.forEach((b) => { b.disabled = false; }); }
  };
  f.addEventListener('input', (e) => { e.target.removeAttribute('aria-invalid'); });
  f.querySelector('[data-close]').onclick = () => { dlg.close(); onCancel?.(); };
  if (act) f.querySelector('.topact').onclick = () => { if (!unsaved(act.say)) act.run(); };
  // Màn hình hẹp: lịch sử nằm dưới form, nút này đưa xuống ngay. Màn hình rộng: lịch sử nằm bên phải nên nút được ẩn.
  if (split) f.querySelector('.tolog').onclick = () => { const h = f.querySelector('.diary h3'); h.tabIndex = -1; h.focus({ preventScroll: true }); h.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  f.onsubmit = (e) => {
    e.preventDefault(); if (!onSave) return;
    const bad = [...f.elements].find((x) => x.willValidate && (!x.checkValidity() || (x.required && !x.value.trim())));
    if (bad) { err.textContent = `Check the field “${bad.closest('label')?.querySelector('span')?.textContent ?? ''}”.`; bad.setAttribute('aria-invalid', 'true'); bad.focus(); return; }
    const v = Object.fromEntries(fields.filter((x) => x.type !== 'html' && x.fixed === undefined).flatMap((x) => (x.type === 'dates' ? ['start', 'end'] : x.type === 'blocked' ? ['blocked', 'blocker'] : [x.name])).map((n) => { const el = f.elements[n]; return [n, !el ? '' : el.type === 'checkbox' ? el.checked : el.type === 'password' ? el.value : el.value.trim()]; }));
    const problem = check?.(v); if (problem) { err.textContent = problem; return; }
    run((force) => onSave(v, force), typeof done === 'function' ? done(v) : done, after);
  };
  const bin = f.querySelector('[data-del]');
  if (bin) bin.onclick = () => { if (bin.dataset.sure) run(() => onDelete(), del[2]); else { bin.dataset.sure = 1; bin.textContent = del[1]; } };
  dlg.onclose = closeFloat; if (!dlg.open) dlg.showModal(); blank = filled();
  return f;
}
function conflict(f, run, fn, then) {
  const box = f.querySelector('.err');
  box.innerHTML = 'Someone else edited this item after you opened it. <button type="button" id="f-reload">Discard mine, load the latest</button> <button type="button" id="f-force">Overwrite with mine</button>';
  box.querySelector('#f-reload').onclick = async () => { $('dlg').close(); await store.refresh().catch(() => {}); toast('Latest version loaded'); };
  box.querySelector('#f-force').onclick = () => run(() => fn(true), 'Overwritten', then);
}
export function message(e) {
  if (e?.name === 'ConflictError') return 'Someone else just edited this item. The latest version has been loaded, please try again.';
  if (e?.name === 'NotAllowedError') return 'The browser has not allowed writing to the folder. Open Data and grant access again.';
  if (e?.name === 'NotFoundError') return 'The data folder was not found. It may have been moved or stopped syncing.';
  return e?.message || 'Something went wrong. Try again.';
}
// Thao tác nhanh ngoài form (kéo thẻ, đổi trạng thái): báo lỗi và tải lại bản mới.
export async function quick(fn, done) {
  try { await fn(); if (done) toast(done); return true; } catch (e) { toast(message(e)); await store.refresh().catch(() => {}); store.dispatchEvent(new Event('change')); }
}
export const tagFor = (coll, id) => { const tag = store.tag(coll, id); return (force) => (force === true ? null : tag); };
