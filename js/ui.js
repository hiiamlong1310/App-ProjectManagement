import { esc } from './util.js';
import { store } from './store.js';

const $ = (id) => document.getElementById(id);
let toastTimer;
export function toast(text) { const t = $('toast'); t.textContent = text; t.className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3500); }
export const options = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('');
export const people = (blank = 'Chưa giao') => [['', blank], ...store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi')).map((m) => [m.id, m.name])];
export const lineList = () => store.all('lines').sort((a, b) => a.name.localeCompare(b.name, 'vi'));

function field(f) {
  const a = `id="f-${f.name}" name="${f.name}"${f.required ? ' required' : ''}`;
  if (f.type === 'html') return f.html;
  if (f.type === 'check') return `<label class="check"><input type="checkbox" ${a}${f.value ? ' checked' : ''}> ${esc(f.label)}</label>`;
  let input;
  if (f.type === 'select') input = `<select ${a}>${options(f.options, f.value)}</select>`;
  else if (f.type === 'area') input = `<textarea ${a} rows="${f.rows ?? 3}" maxlength="2000">${esc(f.value)}</textarea>`;
  else if (f.type === 'range') input = `<span class="range"><input type="range" ${a} min="0" max="100" step="5" value="${esc(f.value ?? 0)}"><output>${esc(f.value ?? 0)}%</output></span>`;
  else input = `<input type="${f.type ?? 'text'}" ${a} value="${esc(f.value)}"${f.type === 'number' ? ` min="${f.min ?? 0}" step="${f.step ?? 1}" inputmode="decimal"` : ' maxlength="200"'}>`;
  return `<label class="${f.half ? 'half' : ''}"><span>${esc(f.label)}</span>${input}</label>`;
}
export function closeDialog() { $('dlg').close(); }
// onSave và onDelete ném lỗi thì form vẫn mở, người dùng không mất nội dung đã nhập.
export function form({ title, fields, onSave, onDelete, saveLabel = 'Lưu', check }) {
  const dlg = $('dlg');
  dlg.innerHTML = `<form novalidate><h2>${esc(title)}</h2><div class="fields">${fields.map(field).join('')}</div><p class="err" role="alert"></p>
    <footer>${onDelete ? '<button type="button" class="danger" data-del>Xóa</button>' : ''}<button type="button" data-close>Hủy</button><button class="primary">${esc(saveLabel)}</button></footer></form>`;
  const f = dlg.querySelector('form'), err = f.querySelector('.err');
  const run = async (fn, done) => {
    err.textContent = ''; const btns = [...f.querySelectorAll('footer button')]; btns.forEach((b) => { b.disabled = true; });
    try { await fn(); dlg.close(); if (done) toast(done); } catch (e) {
      if (e.name === 'ConflictError') conflict(f, run, fn); else err.textContent = message(e);
    } finally { btns.forEach((b) => { b.disabled = false; }); }
  };
  f.addEventListener('input', (e) => { if (e.target.type === 'range') e.target.nextElementSibling.textContent = `${e.target.value}%`; });
  f.querySelector('[data-close]').onclick = () => dlg.close();
  f.onsubmit = (e) => {
    e.preventDefault();
    const bad = [...f.elements].find((x) => x.willValidate && (!x.checkValidity() || (x.required && !x.value.trim())));
    if (bad) { err.textContent = `Hãy kiểm tra ô “${bad.closest('label')?.querySelector('span')?.textContent ?? ''}”.`; bad.focus(); return; }
    const v = Object.fromEntries(fields.filter((x) => x.type !== 'html').map((x) => [x.name, x.type === 'check' ? f.elements[x.name].checked : f.elements[x.name].value.trim()]));
    const problem = check?.(v); if (problem) { err.textContent = problem; return; }
    run((force) => onSave(v, force), 'Đã lưu');
  };
  const del = f.querySelector('[data-del]');
  if (del) del.onclick = () => { if (del.dataset.sure) run(() => onDelete(), 'Đã xóa'); else { del.dataset.sure = 1; del.textContent = 'Bấm lần nữa để xóa'; } };
  if (!dlg.open) dlg.showModal();
}
function conflict(f, run, fn) {
  const box = f.querySelector('.err');
  box.innerHTML = 'Người khác vừa sửa mục này sau khi bạn mở. <button type="button" id="f-reload">Bỏ phần của tôi, xem bản mới</button> <button type="button" id="f-force">Ghi đè bằng phần của tôi</button>';
  box.querySelector('#f-reload').onclick = async () => { $('dlg').close(); await store.refresh().catch(() => {}); toast('Đã tải bản mới nhất'); };
  box.querySelector('#f-force').onclick = () => run(() => fn(true), 'Đã ghi đè');
}
export function message(e) {
  if (e?.name === 'ConflictError') return 'Người khác vừa sửa mục này. App đã tải lại bản mới, hãy thử lại.';
  if (e?.name === 'NotAllowedError') return 'Trình duyệt chưa cho phép ghi vào thư mục. Hãy mở mục Dữ liệu và cấp quyền lại.';
  if (e?.name === 'NotFoundError') return 'Không tìm thấy thư mục dữ liệu. Có thể thư mục đã bị chuyển hoặc ngừng đồng bộ.';
  return e?.message || 'Có lỗi xảy ra. Hãy thử lại.';
}
// Thao tác nhanh ngoài form (kéo thẻ, đổi trạng thái): báo lỗi và tải lại bản mới.
export async function quick(fn, done) {
  try { await fn(); if (done) toast(done); } catch (e) { toast(message(e)); await store.refresh().catch(() => {}); store.dispatchEvent(new Event('change')); }
}
export const tagFor = (coll, id) => { const tag = store.tag(coll, id); return (force) => (force === true ? null : tag); };
