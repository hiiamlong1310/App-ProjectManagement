// Các ô nhập có tương tác riêng trong form: gợi ý tên, lịch chọn khoảng ngày, ô dán link, thanh tiến độ, nút Blocked.
import { esc, today, addDays, dm, dmy, dates, weekday, isWeekend, parse, monday, monthYear, clamp, plain, splitLinks, safeLink, fileKind } from './util.js';
import { holidays, holidayOn } from './holidays.js';
import { icon } from './icons.js';
import { MOST, addTags, splitTags, tagKey, tagTone } from './tags.js';
import { newRule, setRepeat, turns, sayDay, LONGEST } from './repeat.js';
import { spell } from './plan.js';

/* ---------- Khung nổi: mỗi lúc chỉ mở một khung, bấm ra ngoài hoặc Esc thì đóng ---------- */
let opened = null;
export function closeFloat() { opened?.close(); }
export function leaveFloat() { const f = opened; f?.close(); f?.back?.(); } // đóng rồi trả con trỏ về nút đã mở khung
export const floating = (panel) => opened?.panel === panel;
export const replace = () => opened?.place(); // khung vừa đổi cỡ thì đặt lại chỗ
// anchor là một nút, hoặc một hàm tìm nút: màn hình phía sau vẽ lại thì nút cũ không còn, phải tìm lại theo mã.
// aside: ưu tiên mở bên cạnh nút, để không che phần phía dưới.
export function float(anchor, panel, { back, onClose, aside } = {}) {
  closeFloat();
  const stop = new AbortController(), on = { signal: stop.signal, capture: true }, spot = () => (typeof anchor === 'function' ? anchor() : anchor); let last;
  const place = () => {
    const now = spot()?.getBoundingClientRect(), a = now?.width || !last ? now ?? new DOMRect(8, 8) : last, h = panel.offsetHeight, below = innerHeight - a.bottom; last = a;
    const w = panel.offsetWidth, x = !aside ? 0 : a.left - w - 10 >= 8 ? a.left - w - 10 : a.right + w + 10 <= innerWidth - 8 ? a.right + 10 : 0;
    panel.style.left = `${x || clamp(a.left, 8, Math.max(8, innerWidth - w - 8))}px`;
    panel.style.top = x ? `${clamp(a.top, 8, Math.max(8, innerHeight - h - 8))}px` : `${clamp(below > h + 14 || below > a.top ? a.bottom + 6 : a.top - h - 6, 8, Math.max(8, innerHeight - h - 8))}px`;
  };
  panel.hidden = false; place();
  addEventListener('resize', place, on); addEventListener('scroll', (e) => { if (!panel.contains(e.target)) place(); }, on);
  document.addEventListener('pointerdown', (e) => { if (!panel.contains(e.target) && !spot()?.contains(e.target)) closeFloat(); }, on);
  // Esc chỉ đóng khung nổi, không đóng cả form.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leaveFloat(); } }, on);
  opened = { panel, place, back, close() { stop.abort(); panel.hidden = true; opened = null; onClose?.(); } };
}

/* ---------- Tên việc: gõ chữ nào thì gợi ý tên đã dùng có chữ đó, không phân biệt dấu ---------- */
// source: danh sách tên, hoặc hàm nhận chữ đang gõ (đã bỏ dấu) và trả về các dòng { t, more, ic }. take: làm gì khi chọn một dòng.
// first: đánh dấu sẵn kết quả đầu tiên, nhấn Enter là mở ngay.
export function suggest(input, source, { label = 'Names used before', first = false, choose = (r) => { input.value = r.t; } } = {}) {
  const from = typeof source === 'function' ? source : (q) => source.filter((n) => plain(n).includes(q) && n !== input.value.trim()).sort((a, b) => plain(b).startsWith(q) - plain(a).startsWith(q)).slice(0, 6).map((t) => ({ t }));
  const list = document.createElement('ul'); let at = -1, rows = [];
  Object.assign(list, { className: 'float names', id: `${input.id}-list`, hidden: true }); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', label);
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': list.id, 'aria-expanded': 'false' })) input.setAttribute(k, v);
  (input.closest('label') ?? input.parentElement).after(list);
  const mark = (i) => { at = i; [...list.children].forEach((li, n) => li.setAttribute('aria-selected', n === i)); if (i < 0) input.removeAttribute('aria-activedescendant'); else { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest' }); } };
  const take = (i) => { const r = rows[i]; input.removeAttribute('aria-invalid'); closeFloat(); choose(r); input.focus(); };
  const find = () => {
    const q = plain(input.value.trim());
    rows = q ? from(q) : [];
    if (!rows.length) { if (opened?.panel === list) closeFloat(); return; }
    list.innerHTML = rows.map((r, i) => `<li role="option" id="${list.id}-${i}" data-i="${i}">${icon(r.ic ?? 'clock')}<span>${marked(r.t, q)}${r.more ? `<small>${esc(r.more)}</small>` : ''}</span></li>`).join('');
    list.style.width = `${Math.max(input.offsetWidth, Math.min(360, innerWidth - 32))}px`; if (opened?.panel === list) opened.place(); else { float(input, list, { back: () => input.focus(), onClose: () => input.setAttribute('aria-expanded', 'false') }); input.setAttribute('aria-expanded', 'true'); } mark(first && rows[0].id ? 0 : -1);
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

// Gạch chân phần khớp với chữ đang gõ (q đã bỏ dấu).
export function marked(text, q) {
  const t = text.normalize('NFC'), s = q ? plain(t).indexOf(q) : -1;
  return s < 0 ? esc(t) : `${esc(t.slice(0, s))}<mark>${esc(t.slice(s, s + q.length))}</mark>${esc(t.slice(s + q.length))}`;
}

/* ---------- Lịch dùng chung: tuần bắt đầu thứ Hai, cuối tuần và ngày lễ màu đỏ, ngày lễ có ghi chú bên dưới ---------- */
export const spoken = (d) => (d === today() ? `Today, ${dm(d)}` : d === addDays(today(), 1) ? `Tomorrow, ${dm(d)}` : `${weekday(d)}, ${d.slice(0, 4) === today().slice(0, 4) ? dm(d) : dmy(d)}`);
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
  box.addEventListener('change', show); // ô Repeat cũng đổi được ngày hạn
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
// Chọn một ngày: màn hình Today, hoặc hạn riêng của một việc nhỏ. Trong hộp thoại thì lịch phải nằm trong hộp thoại mới bấm được.
export function pickDay(anchor, day, choose, onClose, { title = 'Go to a <b>day</b>', jump = [[today(), 'Today']], at = day } = {}) {
  const cal = document.createElement('div'); cal.className = 'cal float'; cal.hidden = true; cal.setAttribute('role', 'dialog'); cal.setAttribute('aria-label', 'Choose a day'); (anchor.closest('dialog') ?? document.body).append(cal);
  const to = calendar(cal, { title: () => title, picked: () => [day, day], extra: () => quick(jump), choose: (d) => { choose(d); closeFloat(); } });
  float(anchor, cal, { back: () => anchor.focus(), onClose: () => { cal.remove(); onClose?.(); } }); to(at);
}
// Chọn một dòng trong danh sách ngắn. rows: [[giá trị, html]].
export function menu(anchor, rows, value, label, choose) {
  const box = document.createElement('div'); box.className = 'menu float'; box.hidden = true; box.setAttribute('role', 'menu'); box.setAttribute('aria-label', label);
  box.innerHTML = rows.map(([v, html]) => `<button type="button" role="menuitemradio" aria-checked="${v === value}" data-v="${esc(v)}">${html}</button>`).join(''); (anchor.closest('dialog') ?? document.body).append(box);
  box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { closeFloat(); choose(b.dataset.v); } });
  box.addEventListener('keydown', (e) => { const n = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!n) return; e.preventDefault(); const l = [...box.children]; l[(l.indexOf(document.activeElement) + n + l.length) % l.length].focus(); });
  float(anchor, box, { back: () => anchor.focus(), onClose: () => box.remove() }); (box.querySelector('[aria-checked=true]') ?? box.firstElementChild).focus();
}

/* ---------- Lặp lại: mọi mục có sẵn theo ngày đang chọn, thường chỉ cần gạt nút và chọn ngày, tuần hoặc tháng ---------- */
// field: { value: luật đang có, task: công việc đang sửa, fresh: đang tạo việc mới }.
export function repeatBox(box, form, field) {
  const out = box.querySelector('[name=repeat]'), sw = form.querySelector('#f-again'), day = form.querySelector('#f-onday'), len = form.querySelector('#f-len'), work = form.querySelector('#f-work'), days = [...box.querySelectorAll('.ondays input')], note = box.querySelector('.nexts'), date = (k) => form.elements[k].value;
  let rule = field.value ? { ...field.value } : null, own = !!rule, wasEnd = ''; // own: người dùng đã tự chọn thứ, ngày hoặc hạn, nên không đổi theo ô ngày nữa
  const WORK = { day: 'Skip weekends and holidays', week: 'On a holiday, move to the next working day', month: 'On a day off, move to the next working day' };
  const due = (n) => (n === 0 ? 'the same day' : n === 1 ? 'the next day' : `${n} days later`);
  const show = () => {
    const on = sw.checked, r = rule; box.classList.toggle('on', on); box.querySelector('.reveal').inert = !on; out.value = on ? JSON.stringify(r) : ''; if (!r) return;
    box.querySelectorAll('[name=every]').forEach((x) => { x.checked = x.value === r.every; }); box.querySelectorAll('[data-for]').forEach((x) => { x.hidden = x.dataset.for !== r.every; });
    days.forEach((x) => { x.checked = r.every === 'week' && r.on.includes(Number(x.value)); }); if (r.every === 'month') day.value = r.on;
    const most = [...new Set([0, 1, 2, 3, 4, 5, 6, 7, 10, 14, 21, 30, r.len])].sort((a, b) => a - b); len.innerHTML = most.map((n) => `<option value="${n}"${n === r.len ? ' selected' : ''}>${due(n)}</option>`).join('');
    work.checked = r.work; work.nextElementSibling.textContent = WORK[r.every];
    const next = turns(setRepeat({ id: 'x', ...field.task, start: date('start') }, r, today()), holidays(), { n: 3 });
    note.innerHTML = `<b>Next: ${next.map((x) => sayDay(x.start)).join(', ')}.</b> Each new task opens on its day, even if the last one is not done. All of them share one update history.`;
  };
  // Việc hàng ngày thì mỗi việc xong trong ngày: hạn mặc định (ngày mai) chuyển về cùng ngày. Đổi sang tuần hoặc tháng thì trả lại.
  const fit = (every) => {
    if (!field.fresh) return; const end = form.elements.end, set = (d) => { end.value = d; end.dispatchEvent(new Event('change', { bubbles: true })); };
    if (every === 'day' && date('end') === addDays(date('start'), 1)) { wasEnd = date('end'); set(date('start')); } else if (every !== 'day' && wasEnd && date('end') === date('start')) { const d = wasEnd; wasEnd = ''; set(d); }
  };
  const pick = (every) => { if (!own) fit(every); rule = { ...newRule(every, date('start'), date('end')), ...(own && rule ? { len: rule.len, work: rule.work } : {}) }; show(); };
  sw.addEventListener('change', () => { if (sw.checked && !rule) pick('day'); else { if (!own && sw.checked) fit(rule.every); else if (!sw.checked && !own) fit(''); show(); } });
  box.addEventListener('change', (e) => {
    e.stopPropagation(); const x = e.target;
    if (x.name === 'every') pick(x.value);
    else if (x === day) { own = true; rule = { ...rule, on: Number(day.value) }; show(); }
    else if (x === len) { own = true; rule = { ...rule, len: Math.min(LONGEST, Number(len.value)) }; show(); }
    else if (x === work) { rule = { ...rule, work: work.checked }; show(); }
    else { const on = days.filter((d) => d.checked).map((d) => Number(d.value)); if (on.length) { own = true; rule = { ...rule, on }; } show(); } // phải còn ít nhất một thứ
  });
  form.addEventListener('change', (e) => { if (['start', 'end'].includes(e.target.name) && rule) { if (!own) rule = { ...newRule(rule.every, date('start'), date('end')), work: rule.work }; show(); } });
  show();
}

/* ---------- Thời gian cần để làm xong: bấm một mức có sẵn, bấm lần nữa thì bỏ. Mức khác thì chọn trong danh sách ---------- */
const NEED = [30, 60, 120, 240, 480], MORE = [15, 45, 90, 180, 300, 360, 600, 720, 900, 1200, 1500, 1800, 2400, 3000, 3600, 4800, 6000, 7200, 9600, 12000];
export function needBox(box) {
  const out = box.querySelector('[name=need]'), row = box.querySelector('.lens');
  const draw = () => { const v = Number(out.value), rest = [...new Set([...MORE, ...(v && !NEED.includes(v) ? [v] : [])])].sort((a, b) => a - b); row.innerHTML = `${NEED.map((n) => `<button type="button" data-len="${n}" aria-pressed="${n === v}">${spell(n)}</button>`).join('')}<select id="f-need" aria-label="Another length" class="${rest.includes(v) ? 'on' : ''}"><option value="">Other</option>${rest.map((n) => `<option value="${n}"${n === v ? ' selected' : ''}>${spell(n)}</option>`).join('')}</select>`; };
  const set = (v) => { out.value = v || ''; out.dispatchEvent(new Event('change', { bubbles: true })); draw(); };
  row.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const n = Number(b.dataset.len); set(n === Number(out.value) ? 0 : n); row.querySelector(`[data-len="${n}"]`).focus(); });
  row.addEventListener('change', (e) => { e.stopPropagation(); set(Number(e.target.value)); row.querySelector('select').focus(); }); draw();
}

/* ---------- Link: mỗi link một ô riêng, dán xong thì rút gọn thành loại file ---------- */
export const fileBox = (u, remove = '') => { const k = fileKind(u); return `<span class="file ${k.tone}"><a href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(k.name ? `${k.name}\n${u}` : u)}">${icon(k.icon)}<span>${esc(k.label)}</span></a>${remove}</span>`; };
// Gõ chữ thường thì tìm tài liệu trong Library theo tên (field.find), chọn là thêm mọi link của tài liệu đó.
export function linkBoxes(box, form, field) {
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
    const good = splitLinks(text).map(safeLink).filter(Boolean); if (!good.length) return false;
    const fresh = good.filter((u) => !list.includes(u)); list = [...list, ...fresh]; entry.value = ''; tip.hidden = true; entry.removeAttribute('aria-invalid'); draw(fresh); return true;
  };
  const bad = () => { tip.hidden = false; entry.setAttribute('aria-invalid', 'true'); };
  entry.addEventListener('paste', (e) => { const text = e.clipboardData?.getData('text') ?? ''; if (take(text)) e.preventDefault(); else if (text.trim()) setTimeout(bad); });
  entry.addEventListener('input', () => { tip.hidden = true; sync(); });
  entry.addEventListener('change', () => { if (entry.value.trim() && !take(entry.value)) bad(); });
  entry.addEventListener('keydown', (e) => { if (e.key === 'Enter' && entry.value.trim()) { e.preventDefault(); if (!take(entry.value)) bad(); } });
  files.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; list.splice(Number(b.dataset.i), 1); draw(); entry.focus(); });
  if (field?.find) suggest(entry, (q) => (safeLink(entry.value.trim()) ? [] : field.find(q)), { label: 'Documents in the Library', choose: (r) => take(r.links.join('\n')) });
  draw();
}

/* ---------- Thẻ: gõ rồi Enter hoặc dấu phẩy là thêm, bấm thẻ hay dùng để khỏi gõ. Đang gõ thì gợi ý thẻ đã có ---------- */
export function tagBoxes(box, form, field) {
  const out = box.querySelector('[name=tags]'), entry = box.querySelector('.entry'), files = box.querySelector('.files'), more = box.querySelector('.tagmore'), known = field.use.map((x) => x.name);
  let list = addTags([], field.value ?? []);
  const sync = () => { out.value = JSON.stringify(addTags(list, splitTags(entry.value), known)); }; // chữ gõ dở chưa Enter vẫn được lưu
  const draw = (from = list.length) => {
    const has = new Set(list.map(tagKey)), full = list.length >= MOST, rest = field.use.filter((x) => !has.has(x.key)).slice(0, 8);
    files.querySelectorAll('.tag').forEach((x) => x.remove());
    entry.insertAdjacentHTML('beforebegin', list.map((n, i) => `<span class="tag ${tagTone(n)}${i >= from ? ' fresh' : ''}"><span>${esc(n)}</span><button type="button" data-i="${i}" aria-label="Remove the tag ${esc(n)}">${icon('close')}</button></span>`).join(''));
    entry.readOnly = full; entry.placeholder = full ? `${MOST} tags is the most` : list.length ? 'Add another tag' : 'Type any tag, then press Enter';
    more.hidden = full || !rest.length; more.innerHTML = rest.map((x) => `<button type="button" class="tag ${tagTone(x.name)}" data-tag="${esc(x.name)}" aria-label="Add the tag ${esc(x.name)}"><span>${esc(x.name)}</span></button>`).join(''); sync();
  };
  const add = (names) => { const n = list.length; list = addTags(list, names, known); entry.value = ''; draw(n); };
  entry.addEventListener('input', (e) => {
    if (!e.isComposing) {
      if (/^\s*#/.test(entry.value)) entry.value = entry.value.replace(/^[\s#]+/, ''); // ai quen gõ #thẻ cũng được
      if (/[,;，；]/.test(entry.value)) { const l = entry.value.split(/[,;，；]/), tail = l.pop().trimStart(); add(splitTags(l.join(','))); entry.value = tail; }
    }
    sync();
  });
  entry.addEventListener('paste', (e) => { const l = splitTags(e.clipboardData?.getData('text')); if (l.length > 1) { e.preventDefault(); add([...splitTags(entry.value), ...l]); } });
  suggest(entry, (q) => {
    const raw = splitTags(entry.value)[0] ?? '', k = tagKey(raw), has = new Set(list.map(tagKey)), starts = (x) => plain(x.name).startsWith(q);
    const found = field.use.filter((x) => !has.has(x.key) && plain(x.name).includes(q)).sort((a, b) => starts(b) - starts(a)).slice(0, 6);
    return [...found.map((x) => ({ id: starts(x) ? x.key : '', t: x.name, more: `Used in ${x.n} task${x.n === 1 ? '' : 's'}`, ic: 'tag' })), ...(!k || has.has(k) || field.use.some((x) => x.key === k) ? [] : [{ t: raw, more: 'New tag', ic: 'plus' }])];
  }, { label: 'Tags used before', first: true, choose: (r) => add([r.t]) });
  entry.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.defaultPrevented && entry.value.trim()) { e.preventDefault(); closeFloat(); add(splitTags(entry.value)); }
    else if (e.key === 'Backspace' && !e.repeat && !entry.value && list.length) { list.pop(); draw(); }
  });
  for (const el of [files, more]) el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); }); // giữ con trỏ ở ô gõ
  files.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; list.splice(Number(b.dataset.i), 1); draw(); entry.focus(); });
  more.addEventListener('click', (e) => { const b = e.target.closest('[data-tag]'); if (!b) return; const i = [...more.children].indexOf(b); closeFloat(); add([b.dataset.tag]); (e.detail ? entry : more.children[i] ?? more.lastElementChild ?? entry).focus({ preventScroll: true }); });
  draw();
}

/* ---------- Việc nhỏ trong form: mỗi việc một dòng, gõ tên rồi Enter là thêm, dán nhiều dòng là thêm nhiều việc ---------- */
// Tên từ danh sách dán vào: bỏ dấu đầu dòng và số thứ tự.
const lines = (text) => text.split(/\r?\n/).map((x) => x.replace(/^\s*(?:[-*•–]|\d+[.)]|\[[ x]?\])\s+/i, '').trim().slice(0, 200)).filter(Boolean);
export function subRows(box, form, field) {
  const out = box.querySelector('[name=subs]'), ul = box.querySelector('ul'), entry = box.querySelector('.entry'), sum = box.querySelector('output'), tip = box.querySelector('.tip'), bar = form.elements.progress, prog = bar?.closest('.prog');
  const list = field.value.map((s) => ({ ...s, ...(field.asks?.[`sub_${s.id}`] ? { to: field.asks[`sub_${s.id}`].to } : {}) })), face = (id) => field.people.find(([v]) => v === id) ?? [id, 'Former member', ''], owner = () => form.elements.memberId?.value ?? field.owner ?? '';
  const mine = (id) => !field.ask || !id || id === field.me; // giao ngay được, không cần ai đồng ý
  const sync = () => {
    const extra = entry.value.trim(), all = [...list.filter((s) => s.title.trim()), ...(extra ? [field.make(extra)] : [])], done = all.filter((s) => s.done).length;
    out.value = JSON.stringify(all.map((s) => ({ ...s, title: s.title.trim() }))); sum.textContent = list.length ? `${done}/${all.length}` : '';
    tip.hidden = !list.some((s) => !s.to && !mine(s.memberId) && s.memberId !== field.value.find((x) => x.id === s.id)?.memberId);
    if (!prog) return;
    // Có việc nhỏ thì % tự tính, thanh kéo chỉ để xem. Bỏ hết việc nhỏ thì kéo tay lại như thường.
    prog.classList.toggle('auto', all.length > 0); bar.disabled = all.length > 0; bar.step = all.length ? 1 : 5;
    if (all.length) { bar.value = Math.round((100 * done) / all.length); bar.dispatchEvent(new Event('input', { bubbles: true })); }
  };
  const row = (s) => { const [, name, img] = face(s.to ?? s.memberId), who = s.to ? `Waiting for ${name} to accept` : s.memberId ? name : 'Same person as the task'; return `<li data-id="${esc(s.id)}" class="${s.done ? 'done' : ''}"><label class="tick"><input type="checkbox"${s.done ? ' checked' : ''} aria-label="Done"></label><input class="subname" maxlength="200" value="${esc(s.title)}" aria-label="Sub task name"><button type="button" class="subwho${s.to ? ' wait' : ''}" data-do="who" aria-haspopup="menu" aria-label="Person: ${esc(who)}" title="${esc(who)}">${s.memberId || s.to ? img : icon('user')}</button><button type="button" class="subday${s.end && s.end < today() && !s.done ? ' late' : ''}" data-do="day" aria-haspopup="dialog" aria-label="Due date: ${s.end ? dm(s.end) : 'same as the task'}" title="${s.end ? `Due ${dm(s.end)}` : 'Same due date as the task'}">${s.end ? dm(s.end) : icon('calendar')}</button><button type="button" class="subdel" data-do="del" aria-label="Remove ${esc(s.title)}">${icon('close')}</button></li>`; };
  const draw = (focus) => { ul.innerHTML = list.map(row).join(''); ul.hidden = !list.length; sync(); if (focus) ul.querySelector(focus)?.focus(); };
  const add = (names) => { list.push(...names.slice(0, 100 - list.length).map((t) => field.make(t))); entry.value = ''; draw(); ul.lastElementChild?.classList.add('fresh'); entry.focus(); entry.scrollIntoView({ block: 'nearest' }); };
  const of = (el) => list.find((s) => s.id === el.closest('li')?.dataset.id);
  entry.addEventListener('keydown', (e) => { if (e.key === 'Enter' && entry.value.trim()) { e.preventDefault(); add([entry.value.trim()]); } });
  entry.addEventListener('paste', (e) => { const l = lines(e.clipboardData?.getData('text') ?? ''); if (l.length > 1) { e.preventDefault(); add(l); } });
  entry.addEventListener('input', sync);
  ul.addEventListener('input', (e) => { const s = of(e.target); if (e.target.type === 'checkbox') { s.done = e.target.checked; e.target.closest('li').classList.toggle('done', s.done); } else s.title = e.target.value; sync(); });
  ul.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.subname')) { e.preventDefault(); entry.focus(); } });
  ul.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]'), s = b && of(b); if (!s) return; const again = `[data-id="${s.id}"] [data-do=${b.dataset.do}]`;
    if (b.dataset.do === 'del') { const i = list.indexOf(s); list.splice(i, 1); draw(); (ul.children[Math.min(i, list.length - 1)]?.querySelector('.subdel') ?? entry).focus(); }
    else if (b.dataset.do === 'who') menu(b, field.people.filter(([v]) => v !== owner() || v === s.memberId).map(([v, n, img]) => [v, `${v ? img : `<span class="av sm t-slate">${icon('user')}</span>`}${esc(v ? n : 'Same person as the task')}`]), s.to ?? s.memberId, 'Person', (v) => { s.memberId = v; delete s.to; draw(again); });
    else pickDay(b, s.end, (d) => { s.end = d; draw(again); }, null, { title: 'Select the <b>due date</b>', at: s.end || form.elements.end?.value || today(), jump: [['', 'Same as the task'], [today(), 'Today'], [addDays(today(), 1), 'Tomorrow']] });
  });
  draw();
}
// Chỉ đánh dấu xong, không sửa: dùng trong báo cáo ngày và khi kéo thẻ sang trạng thái trái với việc nhỏ.
export function tickRows(box) {
  const out = box.querySelector('[type=hidden]'), sum = box.querySelector('output'), all = [...box.querySelectorAll('[type=checkbox]')];
  const sync = () => { const on = all.filter((x) => x.checked); out.value = on.map((x) => x.value).join(' '); sum.textContent = `${Math.round((100 * on.length) / all.length)}%`; };
  box.addEventListener('change', sync); sync();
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
