// Các ô nhập có tương tác riêng trong form: gợi ý tên, lịch chọn khoảng ngày, ô dán link, thanh tiến độ, nút Blocked.
import { esc, today, addDays, dm, dmy, dates, weekday, isWeekend, parse, monday, monthYear, clamp, plain, splitLinks, safeLink, fileKind } from './util.js';
import { holidays, holidayOn } from './holidays.js';
import { icon } from './icons.js';

/* ---------- Khung nổi: mỗi lúc chỉ mở một khung, bấm ra ngoài hoặc Esc thì đóng ---------- */
let opened = null;
export function closeFloat() { opened?.close(); }
function float(anchor, panel, { back, onClose } = {}) {
  closeFloat();
  const stop = new AbortController(), on = { signal: stop.signal, capture: true };
  const place = () => {
    const a = anchor.getBoundingClientRect(), h = panel.offsetHeight, below = innerHeight - a.bottom;
    panel.style.left = `${clamp(a.left, 8, Math.max(8, innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.top = `${clamp(below > h + 14 || below > a.top ? a.bottom + 6 : a.top - h - 6, 8, Math.max(8, innerHeight - h - 8))}px`;
  };
  panel.hidden = false; place();
  addEventListener('resize', place, on); addEventListener('scroll', (e) => { if (!panel.contains(e.target)) place(); }, on);
  document.addEventListener('pointerdown', (e) => { if (!panel.contains(e.target) && !anchor.contains(e.target)) closeFloat(); }, on);
  // Esc chỉ đóng khung nổi, không đóng cả form.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFloat(); back(); } }, on);
  opened = { panel, place, close() { stop.abort(); panel.hidden = true; opened = null; onClose?.(); } };
}

/* ---------- Tên việc: gõ chữ nào thì gợi ý tên đã dùng có chữ đó, không phân biệt dấu ---------- */
export function suggest(input, names) {
  const list = document.createElement('ul'); let at = -1, rows = [];
  Object.assign(list, { className: 'float names', id: `${input.id}-list`, hidden: true }); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Names used before');
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': list.id, 'aria-expanded': 'false' })) input.setAttribute(k, v);
  input.closest('label').after(list);
  const mark = (i) => { at = i; [...list.children].forEach((li, n) => li.setAttribute('aria-selected', n === i)); if (i < 0) input.removeAttribute('aria-activedescendant'); else { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest' }); } };
  const take = (i) => { input.value = rows[i]; input.removeAttribute('aria-invalid'); closeFloat(); input.focus(); };
  const find = () => {
    const q = plain(input.value.trim());
    rows = q ? names.filter((n) => plain(n).includes(q) && n !== input.value.trim()).sort((a, b) => plain(b).startsWith(q) - plain(a).startsWith(q)).slice(0, 6) : [];
    if (!rows.length) { if (opened?.panel === list) closeFloat(); return; }
    list.innerHTML = rows.map((n, i) => { const s = plain(n).indexOf(q), t = n.normalize('NFC'); return `<li role="option" id="${list.id}-${i}" data-i="${i}">${icon('clock')}<span>${esc(t.slice(0, s))}<mark>${esc(t.slice(s, s + q.length))}</mark>${esc(t.slice(s + q.length))}</span></li>`; }).join('');
    list.style.width = `${input.offsetWidth}px`; if (opened?.panel === list) opened.place(); else { float(input, list, { back: () => input.focus(), onClose: () => input.setAttribute('aria-expanded', 'false') }); input.setAttribute('aria-expanded', 'true'); } mark(-1);
  };
  input.addEventListener('input', find);
  input.addEventListener('blur', () => { if (opened?.panel === list) closeFloat(); });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % rows.length); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); take(at); }
  });
  list.addEventListener('pointerdown', (e) => e.preventDefault()); // giữ con trỏ ở ô tên
  list.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) take(Number(li.dataset.i)); });
}

/* ---------- Lịch dùng chung: tuần bắt đầu thứ Hai, cuối tuần và ngày lễ màu đỏ, ngày lễ có ghi chú bên dưới ---------- */
const spoken = (d) => (d === today() ? `Today, ${dm(d)}` : d === addDays(today(), 1) ? `Tomorrow, ${dm(d)}` : `${weekday(d)}, ${d.slice(0, 4) === today().slice(0, 4) ? dm(d) : dmy(d)}`);
const shift = (month, n) => { const d = parse(`${month}-01`); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const quick = (list) => `<div class="jump">${list.map(([d, l]) => `<button type="button" data-pick="${d}">${l}<small>${dm(d)}</small></button>`).join('')}</div>`;
// picked(hover): [ngày đầu, ngày cuối] để tô; choose(ngày): người dùng vừa bấm; title và extra vẽ lại mỗi lần.
function calendar(cal, { title, picked, choose, extra, wide }) {
  let month = '', cursor = '';
  const last = () => shift(month, wide && innerWidth > 640 ? 1 : 0); // điện thoại chỉ đủ chỗ cho một tháng
  const paint = (hover) => { const [from, to] = picked(hover); cal.querySelectorAll('[data-d]').forEach((b) => { const d = b.dataset.d; b.classList.toggle('from', d === from); b.classList.toggle('to', d === to); b.classList.toggle('in', d > from && d < to); b.setAttribute('aria-pressed', d === from || d === to); b.tabIndex = d === cursor ? 0 : -1; }); };
  const grid = (m, off) => {
    const first = `${m}-01`, start = monday(first), n = Math.ceil((((parse(first).getDay() + 6) % 7) + parse(addDays(`${shift(m, 1)}-01`, -1)).getDate()) / 7) * 7;
    return `<div class="month"><h4>${monthYear(m)}</h4><div class="days7">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((x, i) => `<small${i > 4 ? ' class="we"' : ''}>${x}</small>`).join('')}${Array.from({ length: n }, (_, i) => addDays(start, i)).map((d) => { const x = holidayOn(d, off); return d.slice(0, 7) !== m ? '<span></span>' : `<button type="button" data-d="${d}" class="${isWeekend(d) ? 'we ' : ''}${x ? 'hol ' : ''}${d === today() ? 'now' : ''}" aria-label="${weekday(d)} ${dmy(d)}${x ? `, ${esc(x.name)}` : ''}"${x ? ` title="${esc(x.name)}"` : ''}>${Number(d.slice(8))}</button>`; }).join('')}</div></div>`;
  };
  const draw = (focus) => {
    const off = holidays(), end = last(), notes = off.filter((x) => x.end.slice(0, 7) >= month && x.start.slice(0, 7) <= end);
    cal.innerHTML = `<div class="calhead"><button type="button" data-go="-1" aria-label="Previous month">${icon('prev')}</button><p role="status">${title()}</p><button type="button" data-go="1" aria-label="Next month">${icon('next')}</button></div>
      <div class="months">${grid(month, off)}${end === month ? '' : grid(end, off)}</div>${notes.length ? `<ul class="calnotes">${notes.map((x) => `<li><b>${dates(x.start, x.end)}</b> ${esc(x.name)}</li>`).join('')}</ul>` : ''}${extra()}`;
    paint(); if (opened?.panel === cal) opened.place(); if (focus) cal.querySelector(`[data-d="${cursor}"]`)?.focus();
  };
  cal.addEventListener('pointerover', (e) => { const b = e.target.closest('[data-d]'); if (b && e.pointerType === 'mouse') paint(b.dataset.d); });
  cal.addEventListener('pointerleave', () => paint());
  cal.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) { month = shift(month, Number(b.dataset.go)); if (![month, last()].includes(cursor.slice(0, 7))) cursor = `${month}-01`; draw(); cal.querySelector(`[data-go="${b.dataset.go}"]`).focus(); } else choose(b.dataset.d ?? b.dataset.pick);
  });
  cal.addEventListener('keydown', (e) => {
    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (!n || !e.target.dataset.d) return;
    e.preventDefault(); cursor = addDays(cursor, n); if (cursor.slice(0, 7) < month) month = cursor.slice(0, 7); else if (cursor.slice(0, 7) > last()) month = shift(month, 1); draw(true);
  });
  return (d) => { cursor = d; if (!month || d.slice(0, 7) < month || d.slice(0, 7) > last()) month = d.slice(0, 7); draw(true); };
}
// Hai ô ngày: bấm ngày đầu, bấm tiếp một ngày nữa là thành ngày cuối. gap: số ngày tự cộng khi ngày cuối bị vượt qua.
export function dateRange(box) {
  const value = { start: box.querySelector('[name=start]'), end: box.querySelector('[name=end]') }, boxes = Object.fromEntries([...box.querySelectorAll('.datebox')].map((b) => [b.dataset.part, b])), cal = box.querySelector('.cal');
  const gap = Number(box.dataset.gap), ask = { start: box.dataset.first, end: box.dataset.last };
  let part = 'start';
  const show = () => { for (const k of ['start', 'end']) { boxes[k].querySelector('b').textContent = spoken(value[k].value); boxes[k].setAttribute('aria-expanded', !cal.hidden && part === k); } };
  const set = (k, d) => { if (value[k].value === d) return; value[k].value = d; value[k].dispatchEvent(new Event('change', { bubbles: true })); };
  const to = calendar(cal, {
    wide: true, title: () => `Select the <b>${ask[part]}</b>`,
    picked: (hover) => [value.start.value, part === 'end' && hover >= value.start.value ? hover : value.end.value],
    extra: () => { const s = value.start.value, now = today(); return !gap ? '' : part === 'end' ? quick([[addDays(s, 1), '+1 day'], [addDays(s, 3), '+3 days'], [addDays(s, 7), '+1 week'], [addDays(s, 14), '+2 weeks']]) : quick([[now, 'Today'], [addDays(now, 1), 'Tomorrow'], [addDays(monday(now), 7), 'Next Monday']]); },
    choose: (d) => {
      if (part === 'start' || d < value.start.value) { set('start', d); if (value.end.value < d) set('end', addDays(d, gap)); part = 'end'; to(d); show(); return; }
      set('end', d); closeFloat(); boxes.end.focus();
    },
  });
  for (const [k, b] of Object.entries(boxes)) b.onclick = () => {
    if (!cal.hidden && part === k) { closeFloat(); return; }
    part = k; const fresh = cal.hidden; if (fresh) float(box.querySelector('.pair'), cal, { back: () => boxes[part].focus(), onClose: show }); to(value[k].value); show();
  };
  show();
}
// Chọn một ngày bất kỳ cho màn hình Today.
export function pickDay(anchor, day, choose, onClose) {
  const cal = document.createElement('div'); cal.className = 'cal float'; cal.hidden = true; cal.setAttribute('role', 'dialog'); cal.setAttribute('aria-label', 'Choose a day'); document.body.append(cal);
  const to = calendar(cal, { title: () => 'Go to a <b>day</b>', picked: () => [day, day], extra: () => quick([[today(), 'Today']]), choose: (d) => { choose(d); closeFloat(); } });
  float(anchor, cal, { back: () => anchor.focus(), onClose: () => { cal.remove(); onClose(); } }); to(day);
}

/* ---------- Link: mỗi link một ô riêng, dán xong thì rút gọn thành loại file ---------- */
export const fileBox = (u, remove = '') => { const k = fileKind(u); return `<span class="file ${k.tone}"><a href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(k.name ? `${k.name}\n${u}` : u)}">${icon(k.icon)}<span>${esc(k.label)}</span></a>${remove}</span>`; };
export function linkBoxes(box) {
  const out = box.querySelector('[name=links]'), entry = box.querySelector('.entry'), tip = box.querySelector('.tip'), files = box.querySelector('.files');
  let list = splitLinks(out.value).filter(safeLink);
  const sync = () => { out.value = [...list, ...splitLinks(entry.value)].join('\n'); };
  const draw = (fresh = []) => {
    files.querySelectorAll('.file').forEach((x) => x.remove());
    entry.insertAdjacentHTML('beforebegin', list.map((u, i) => fileBox(u, `<button type="button" data-i="${i}" aria-label="Remove ${esc(fileKind(u).label)}">${icon('close')}</button>`)).join(''));
    files.querySelectorAll('.file').forEach((x, i) => { if (fresh.includes(list[i])) x.classList.add('fresh'); });
    entry.placeholder = list.length ? 'Paste another link' : 'Paste a link'; sync();
  };
  const take = (text) => { // trả về true nếu có link dùng được
    const good = splitLinks(text).filter(safeLink); if (!good.length) return false;
    const fresh = good.filter((u) => !list.includes(u)); list = [...list, ...fresh]; entry.value = ''; tip.hidden = true; entry.removeAttribute('aria-invalid'); draw(fresh); return true;
  };
  const bad = () => { tip.hidden = false; entry.setAttribute('aria-invalid', 'true'); };
  entry.addEventListener('paste', (e) => { const text = e.clipboardData?.getData('text') ?? ''; if (take(text)) e.preventDefault(); else if (text.trim()) setTimeout(bad); });
  entry.addEventListener('input', () => { tip.hidden = true; sync(); });
  entry.addEventListener('change', () => { if (entry.value.trim() && !take(entry.value)) bad(); });
  entry.addEventListener('keydown', (e) => { if (e.key === 'Enter' && entry.value.trim()) { e.preventDefault(); if (!take(entry.value)) bad(); } });
  files.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; list.splice(Number(b.dataset.i), 1); draw(); entry.focus(); });
  draw();
}

/* ---------- Người phụ trách: vài người hay giao việc hiện sẵn, còn lại nằm sau nút More ---------- */
export function personPick(box) {
  const more = box.querySelector('.more'); if (!more) return;
  more.onclick = () => { box.querySelectorAll('.who[hidden]').forEach((x, i) => { x.hidden = false; if (!i) x.querySelector('input').focus(); }); more.remove(); };
}
/* ---------- Priority và Important: chỉ chạy hoạt ảnh lá cờ, ngôi sao khi người dùng bấm đổi ---------- */
export function duo(box) { box.addEventListener('change', () => { box.classList.remove('live'); void box.offsetWidth; box.classList.add('live'); }); }

/* ---------- Tiến độ và Blocked ---------- */
export function progressBar(box) {
  const input = box.querySelector('input'), num = box.querySelector('output');
  const show = () => { const p = Number(input.value); box.style.setProperty('--p', p); num.textContent = `${p}%`; box.classList.toggle('full', p >= 100); box.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('past', Number(b.dataset.v) <= p)); };
  input.addEventListener('input', show);
  // Đang kéo thì thanh đi sát con trỏ; bấm mốc hoặc dùng phím thì thanh trượt mượt tới nơi.
  input.addEventListener('pointerdown', () => { box.classList.add('drag'); addEventListener('pointerup', () => box.classList.remove('drag'), { once: true }); });
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { input.value = b.dataset.v; input.dispatchEvent(new Event('input', { bubbles: true })); } });
  show();
}
export function blockedSwitch(box, progress) {
  const input = box.querySelector('[type=checkbox]'), more = box.querySelector('.reveal'), note = box.querySelector('small');
  let was = input.checked;
  const show = () => { // 100% là xong nên không thể Blocked; kéo lùi lại thì trả về như cũ
    const done = Number(progress.value) >= 100; input.disabled = done; input.checked = !done && was; note.hidden = !done;
    box.classList.toggle('on', input.checked); if (more) more.inert = !input.checked;
  };
  input.addEventListener('change', () => { was = input.checked; show(); if (was) more?.querySelector('input').focus({ preventScroll: true }); }); progress.addEventListener('input', show);
  show();
}
