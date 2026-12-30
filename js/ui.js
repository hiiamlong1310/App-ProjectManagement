import { esc, num, clamp, splitLinks, safeLink, linkName, dmy } from './util.js';
import { store } from './store.js';
import { icon } from './icons.js';

const $ = (id) => document.getElementById(id);
let toastTimer;
export function toast(text) { const t = $('toast'); t.textContent = text; t.className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3500); }
export const options = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
export const people = (blank = 'Unassigned') => [['', blank], ...store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi')).map((m) => [m.id, m.name])];

// Các mảnh giao diện dùng chung. tone là một lớp màu trong app.css (t-blue, doing, stop...).
export const pill = (tone, label, ic = '') => `<span class="pill ${esc(tone)}">${ic && icon(ic)}${esc(label)}</span>`;
export const meter = (v) => { const p = clamp(num(v), 0, 100); return `<div class="meter"><span><i style="width:${p}%"></i></span><b>${p}%</b></div>`; };
export const figure = (tone, ic, label, value) => `<div class="${tone}"><span class="tile">${icon(ic)}</span><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
const TONES = ['lilac', 'peach', 'blue', 'mint', 'butter', 'rose'];
// Mỗi người giữ một màu cố định tính từ mã, nên không đổi khi thêm bớt người. Tên Việt: lấy chữ đầu của tên gọi.
export function avatar(m, small = false) {
  const tone = m?.id ? TONES[[...m.id].reduce((s, c) => s + c.charCodeAt(0), 0) % TONES.length] : 'slate';
  return `<span class="av${small ? ' sm' : ''} t-${tone}" aria-hidden="true">${esc([...(m?.id ? m.name.trim().split(/\s+/).at(-1) : '')][0]?.toLocaleUpperCase('vi') ?? '?')}</span>`;
}

export const linkList = (links) => { const ok = (Array.isArray(links) ? links : []).map(safeLink).filter(Boolean); return ok.length ? `<span class="links">${ok.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(u)}">${icon('link')}${esc(linkName(u))}</a>`).join('')}</span>` : ''; };
// Ô dán link dùng chung cho công việc và báo cáo ngày.
export const linkFields = (links, disabled = false) => [...(linkList(links) ? [{ type: 'html', html: linkList(links) }] : []), ...(disabled ? [] : [{ name: 'links', label: 'Links to files or reports (one per line)', type: 'area', rows: 2, value: (links ?? []).join('\n') }])];
export const linkProblem = (text) => (splitLinks(text).every(safeLink) ? '' : 'Each link must start with https:// or http://');

// Nút chọn sẵn thay cho danh sách thả xuống: mọi lựa chọn hiện ra, bấm một lần là xong. options: [giá trị, nhãn, chữ nhỏ, hình].
const choice = (name, value, on, label, sub = '', art = '') => `<label class="opt"><input type="radio" name="${name}" value="${esc(value)}"${on ? ' checked' : ''}><span>${art}${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
function pick(f) {
  const cur = String(f.value ?? ''), hint = f.hint ? `<p class="tip"${f.hintOff ? ' hidden' : ''} id="h-${f.name}">${esc(f.hint)}</p>` : '';
  const now = f.options.find(([v]) => v === cur);
  const body = f.disabled ? `<span class="fixed">${now?.[3] ?? ''}${esc(f.type === 'day' ? dmy(cur) : now?.[1] ?? 'Unassigned')}</span><input type="hidden" name="${f.name}" value="${esc(cur)}">`
    : f.options.map(([v, l, sub, art]) => choice(f.type === 'day' ? `${f.name}-q` : f.name, v, v === cur, l, sub, art)).join('') + (f.type === 'day' ? `<input type="date" id="f-${f.name}" name="${f.name}" value="${esc(cur)}" aria-label="${esc(f.label)}: other date" required>` : '');
  return `<div class="pick" role="${f.type === 'day' || f.disabled ? 'group' : 'radiogroup'}" aria-labelledby="l-${f.name}"><span class="lab" id="l-${f.name}">${esc(f.label)}</span><div class="opts">${body}${hint}</div></div>`;
}
function field(f) {
  if (f.type === 'chips' || f.type === 'day') return pick(f);
  const a = `id="f-${f.name}" name="${f.name}"${f.required ? ' required' : ''}${f.disabled ? ' disabled' : ''}${f.auto ? ` autocomplete="${f.auto}"` : ''}`;
  if (f.type === 'html') return f.html;
  if (f.type === 'check') return `<label class="check${f.half ? ' half' : ''}"><input type="checkbox" ${a}${f.value ? ' checked' : ''}> ${esc(f.label)}</label>`;
  let input;
  if (f.type === 'select') input = `<select ${a}>${options(f.options, f.value)}</select>`;
  else if (f.type === 'area') input = `<textarea ${a} rows="${f.rows ?? 3}" maxlength="2000">${esc(f.value)}</textarea>`;
  else if (f.type === 'range') input = `<span class="range"><input type="range" ${a} min="0" max="100" step="5" value="${esc(f.value ?? 0)}"><output>${esc(f.value ?? 0)}%</output></span>`;
  else input = `<input type="${f.type ?? 'text'}" ${a} value="${esc(f.value)}"${f.type === 'number' ? ` min="${f.min ?? 0}" step="${f.step ?? 1}" inputmode="decimal"` : ' maxlength="200"'}>`;
  return `<label class="${f.half ? 'half' : ''}"><span>${esc(f.label)}</span>${input}</label>`;
}
export function closeDialog() { $('dlg').close(); }
// onSave và onDelete ném lỗi thì form vẫn mở, người dùng không mất nội dung đã nhập.
export function form({ title, fields, onSave, onDelete, saveLabel = 'Save', done = 'Saved', check, wide, del = ['Delete', 'Click again to delete', 'Deleted'] }) {
  const dlg = $('dlg');
  dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = `<form novalidate><h2>${esc(title)}</h2><div class="fields">${fields.map(field).join('')}</div><p class="err" role="alert"></p>
    <footer>${onDelete ? `<button type="button" class="danger" data-del>${esc(del[0])}</button>` : ''}<button type="button" data-close>${onSave ? 'Cancel' : 'Close'}</button>${onSave ? `<button class="primary">${esc(saveLabel)}</button>` : ''}</footer></form>`;
  const f = dlg.querySelector('form'), err = f.querySelector('.err');
  const run = async (fn, done) => {
    err.textContent = ''; const btns = [...f.querySelectorAll('footer button')]; btns.forEach((b) => { b.disabled = true; });
    try { await fn(); dlg.close(); if (done) toast(done); } catch (e) {
      if (e.name === 'ConflictError') conflict(f, run, fn); else err.textContent = message(e);
    } finally { btns.forEach((b) => { b.disabled = false; }); }
  };
  f.addEventListener('input', (e) => { e.target.removeAttribute('aria-invalid'); if (e.target.type === 'range') e.target.nextElementSibling.textContent = `${e.target.value}%`; });
  // Bấm ngày có sẵn thì điền vào ô ngày; tự chọn ngày thì nút trùng ngày sáng lên.
  f.addEventListener('change', (e) => { const n = e.target.name; if (n?.endsWith('-q')) { const d = f.elements[n.slice(0, -2)]; d.value = e.target.value; d.dispatchEvent(new Event('change', { bubbles: true })); } else if (e.target.type === 'date') f.querySelectorAll(`[name="${n}-q"]`).forEach((r) => { r.checked = r.value === e.target.value; }); });
  f.querySelector('[data-close]').onclick = () => dlg.close();
  f.onsubmit = (e) => {
    e.preventDefault(); if (!onSave) return;
    const bad = [...f.elements].find((x) => x.willValidate && (!x.checkValidity() || (x.required && !x.value.trim())));
    if (bad) { err.textContent = `Check the field “${(bad.closest('.pick')?.querySelector('.lab') ?? bad.closest('label')?.querySelector('span'))?.textContent ?? ''}”.`; bad.setAttribute('aria-invalid', 'true'); bad.focus(); return; }
    const v = Object.fromEntries(fields.filter((x) => x.type !== 'html').map((x) => [x.name, x.type === 'check' ? f.elements[x.name].checked : x.type === 'password' ? f.elements[x.name].value : f.elements[x.name].value.trim()]));
    const problem = check?.(v); if (problem) { err.textContent = problem; return; }
    run((force) => onSave(v, force), typeof done === 'function' ? done(v) : done);
  };
  const bin = f.querySelector('[data-del]');
  if (bin) bin.onclick = () => { if (bin.dataset.sure) run(() => onDelete(), del[2]); else { bin.dataset.sure = 1; bin.textContent = del[1]; } };
  if (!dlg.open) dlg.showModal();
  return f;
}
function conflict(f, run, fn) {
  const box = f.querySelector('.err');
  box.innerHTML = 'Someone else edited this item after you opened it. <button type="button" id="f-reload">Discard mine, load the latest</button> <button type="button" id="f-force">Overwrite with mine</button>';
  box.querySelector('#f-reload').onclick = async () => { $('dlg').close(); await store.refresh().catch(() => {}); toast('Latest version loaded'); };
  box.querySelector('#f-force').onclick = () => run(() => fn(true), 'Overwritten');
}
export function message(e) {
  if (e?.name === 'ConflictError') return 'Someone else just edited this item. The latest version has been loaded, please try again.';
  if (e?.name === 'NotAllowedError') return 'The browser has not allowed writing to the folder. Open Data and grant access again.';
  if (e?.name === 'NotFoundError') return 'The data folder was not found. It may have been moved or stopped syncing.';
  return e?.message || 'Something went wrong. Try again.';
}
// Thao tác nhanh ngoài form (kéo thẻ, đổi trạng thái): báo lỗi và tải lại bản mới.
export async function quick(fn, done) {
  try { await fn(); if (done) toast(done); } catch (e) { toast(message(e)); await store.refresh().catch(() => {}); store.dispatchEvent(new Event('change')); }
}
export const tagFor = (coll, id) => { const tag = store.tag(coll, id); return (force) => (force === true ? null : tag); };
