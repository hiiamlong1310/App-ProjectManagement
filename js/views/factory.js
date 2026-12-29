import { esc, today, addDays, dm, dmy, weekday, monday, num, fmt, pct, clamp, newId } from '../util.js';
import { store } from '../store.js';
import { EQ_STATUSES, nameOf, summarize, defectTotal, hasActual, equipmentStatus } from '../model.js';
import { form, lineList, options, quick, tagFor, pill, figure } from '../ui.js';
import { icon } from '../icons.js';

export const ui = { day: today(), line: '', edit: false };
const lineName = (id) => store.get('lines', id)?.name ?? 'No line';
const stepper = (unit, label) => `<div class="stepper"><button data-act="fday" data-n="${-unit}" aria-label="Previous ${label}">${icon('prev')}</button><input type="date" id="fday" data-change="fday" value="${ui.day}" aria-label="Choose a date"><button data-act="fday" data-n="${unit}" aria-label="Next ${label}">${icon('next')}</button></div>`;

/* Layout thiết bị */
export function layoutView() {
  const logs = store.all('eqlog'), eq = store.all('equipment').sort((a, b) => String(a.code).localeCompare(String(b.code), 'vi', { numeric: true }));
  const rows = eq.map((e) => ({ e, s: equipmentStatus(logs, e.id, ui.day) })), count = (k) => rows.filter((r) => r.s.status === k).length;
  const img = store.get('settings', 'layout')?.image, safeImg = typeof img === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img) ? img : '';
  return `<div class="bar"><h2>Equipment layout, ${dmy(ui.day)}</h2>${stepper(1, 'day')}<button data-act="layout-edit" aria-pressed="${ui.edit}">${icon(ui.edit ? 'check' : 'move')}${ui.edit ? 'Done arranging' : 'Arrange layout'}</button><button class="primary" data-act="eq-new">${icon('plus')}Add equipment</button></div>
  ${ui.edit ? `<div class="editbar"><p>Drag a machine to move it, or drag its bottom-right corner to resize it.</p><label class="btn">Set floor plan image<input type="file" id="layout-img" data-change="layout-img" accept="image/png,image/jpeg,image/webp"></label>${safeImg ? '<button data-act="img-del">Remove image</button>' : ''}</div>` : ''}
  <p class="legend">${EQ_STATUSES.map(([k, l, i]) => `<span class="eqk ${k}"><i>${i}</i>${l} <b>${count(k)}</b></span>`).join('')}</p>
  <div class="floorwrap"><div class="floor${ui.edit ? ' editing' : ''}" id="floor">${safeImg ? `<img src="${safeImg}" alt="Floor plan">` : ''}${rows.map(({ e, s }) => `<button class="eq ${esc(s.status)}" data-act="${ui.edit ? 'eq-edit' : 'eq-status'}" data-id="${esc(e.id)}" style="left:${num(e.x)}%;top:${num(e.y)}%;width:${num(e.w)}%;height:${num(e.h)}%"><small>${esc(e.code)}, ${esc(lineName(e.lineId))}</small><strong>${esc(e.name)}</strong><span>${EQ_STATUSES.find(([k]) => k === s.status)?.[2] ?? ''} ${nameOf(EQ_STATUSES, s.status)}</span>${ui.edit ? '<u></u>' : ''}</button>`).join('')}${rows.length ? '' : '<p class="empty">No equipment yet. Select Add equipment to start.</p>'}</div></div>
  <div class="scroll"><table><thead><tr><th class="name">Equipment</th><th>Line</th><th>Status</th><th>Notes</th><th>Updated</th></tr></thead><tbody>${rows.map(({ e, s }) => `<tr><td class="name"><button class="link" data-act="eq-status" data-id="${esc(e.id)}">${esc(e.name)}</button></td><td>${esc(lineName(e.lineId))}</td><td class="nw">${pill(s.status, nameOf(EQ_STATUSES, s.status))}</td><td>${esc(s.note)}</td><td>${dm(s.date) || 'Not yet'}</td></tr>`).join('')}</tbody></table></div>`;
}
export function editStatus(id) {
  const e = store.get('equipment', id); if (!e) return;
  const logId = `${ui.day}_${id}`, cur = equipmentStatus(store.all('eqlog'), id, ui.day), tag = tagFor('eqlog', logId), has = store.get('eqlog', logId);
  form({ title: `${e.name}, ${dm(ui.day)}`, fields: [
    { name: 'status', label: 'Status', type: 'select', options: EQ_STATUSES, value: cur.date ? cur.status : 'run' }, { name: 'note', label: 'Notes', type: 'area', value: has?.note }],
  onSave: (v, force) => store.save('eqlog', { id: logId, date: ui.day, equipmentId: id, ...v }, tag(force)) });
}
export function editEquipment(id) {
  const old = store.get('equipment', id), e = old ?? { id: newId('e'), code: '', name: '', lineId: lineList()[0]?.id ?? '', x: 40, y: 40, w: 18, h: 18 }, tag = tagFor('equipment', e.id);
  form({ title: old ? 'Edit equipment' : 'Add equipment', fields: [
    { name: 'name', label: 'Equipment name', value: e.name, required: true }, { name: 'code', label: 'Equipment code', value: e.code, half: true },
    { name: 'lineId', label: 'Line', type: 'select', options: [['', 'Not assigned'], ...lineList().map((l) => [l.id, l.name])], value: e.lineId, half: true }],
  onSave: (v, force) => store.save('equipment', { ...e, ...v }, tag(force)), onDelete: old ? () => store.remove('equipment', e.id, tag()) : null });
}
export function bindLayout(root, setBusy) {
  const floor = root.querySelector('#floor'); if (!floor || !ui.edit) return;
  let moved = false;
  floor.addEventListener('pointerdown', (ev) => {
    const el = ev.target.closest('.eq'), e = el && store.get('equipment', el.dataset.id); if (!e || ev.button) return;
    const r = floor.getBoundingClientRect(), resize = ev.target.tagName === 'U', x0 = ev.clientX, y0 = ev.clientY, n = { ...e }; moved = false;
    el.setPointerCapture(ev.pointerId); setBusy(true);
    const move = (m) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; moved = true;
      const dx = ((m.clientX - x0) / r.width) * 100, dy = ((m.clientY - y0) / r.height) * 100, snap = (v) => Math.round(v);
      if (resize) { n.w = clamp(snap(num(e.w) + dx), 8, 100 - num(e.x)); n.h = clamp(snap(num(e.h) + dy), 9, 100 - num(e.y)); } else { n.x = clamp(snap(num(e.x) + dx), 0, 100 - num(e.w)); n.y = clamp(snap(num(e.y) + dy), 0, 100 - num(e.h)); }
      Object.assign(el.style, { left: `${n.x}%`, top: `${n.y}%`, width: `${n.w}%`, height: `${n.h}%` });
    };
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); setBusy(false); if (moved) quick(() => store.save('equipment', n)); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  });
  // Vừa kéo xong thì không mở form sửa.
  floor.addEventListener('click', (ev) => { if (moved) { ev.stopPropagation(); moved = false; } }, true);
}
export async function setLayoutImage(file) {
  if (!file) return;
  await quick(async () => {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    await store.save('settings', { id: 'layout', image: c.toDataURL('image/jpeg', 0.8) });
  }, 'Floor plan image set');
}

/* Sản xuất và lỗi */
const rec = (day, lineId) => store.get('daily', `${day}_${lineId}`);
export function productionView() {
  const lines = lineList(), week = Array.from({ length: 7 }, (_, i) => addDays(monday(ui.day), i));
  const target = num(store.project.defectTarget), s = summarize(store.all('daily').filter((r) => r.date === ui.day && (!ui.line || r.lineId === ui.line)));
  const head = `<div class="bar"><h2>Production, ${dmy(ui.day)}</h2>${stepper(1, 'day')}<label class="inline">Line <select id="flt-line" data-change="line">${options([['', 'All'], ...lines.map((l) => [l.id, l.name])], ui.line)}</select></label></div>`;
  if (!lines.length) return `${head}<p class="empty">No production lines yet. Add a line in Data.</p>`;
  const bad = s.rate !== null && target && s.rate > target;
  return `${head}<dl class="figures">${figure('t-lilac', 'target', 'Plan', fmt(s.plan))}${figure('t-blue', 'box', 'Actual', s.count ? fmt(s.actual) : 'Not entered')}${figure(s.reach === null ? 't-slate' : s.reach < 90 ? 't-peach' : 't-mint', s.reach !== null && s.reach < 90 ? 'alert' : 'check', 'Plan achieved', s.reach === null ? '–' : pct(s.reach, 0))}${figure(s.rate === null ? 't-slate' : bad ? 't-rose' : 't-mint', bad ? 'alert' : 'check', `Defect rate${target ? `, target ${pct(target)}` : ''}`, s.rate === null ? '–' : pct(s.rate, 2))}</dl>
  <h3>Plan and actual this week</h3><p class="hint">Select a cell to enter the plan, output and defects for that day.</p>
  <div class="scroll"><table class="week"><thead><tr><th class="name">Line</th>${week.map((d) => `<th class="${d === ui.day ? 'sel' : ''}">${weekday(d)} ${dm(d)}</th>`).join('')}</tr></thead><tbody>${lines.filter((l) => !ui.line || l.id === ui.line).map((l) => `<tr><td class="name">${esc(l.name)}</td>${week.map((d) => { const r = rec(d, l.id), q = r && summarize([r]); return `<td class="${d === ui.day ? 'sel' : ''}"><button data-act="daily" data-id="${esc(l.id)}" data-day="${d}" aria-label="${esc(l.name)}, ${dm(d)}">${r ? `<strong>${hasActual(r) ? fmt(r.actual) : '–'}</strong><small>Plan ${fmt(r.plan)}</small>${q.rate !== null ? `<small class="${target && q.rate > target ? 'late' : ''}">Defects ${pct(q.rate, 2)}</small>` : ''}` : '<span class="muted">Enter</span>'}</button></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="charts"><section><h3>Output, last 14 days</h3><p class="legend"><span class="k t-blue">Actual</span><span class="k plan">Plan</span></p><svg id="c-out" class="chart" role="img" aria-label="Actual output compared with plan over 14 days"></svg></section>
  <section><h3>Defect rate, last 14 days</h3><p class="legend"><span class="k rate t-lilac">Defect rate</span>${target ? '<span class="k over t-rose">Above target</span>' : ''}</p><svg id="c-rate" class="chart" role="img" aria-label="Defect rate over 14 days"></svg></section></div>
  <h3>Defect types, last 14 days</h3>${defectBars()}<details><summary>View the 14-day figures as a table</summary><div class="scroll"><table><thead><tr><th class="name">Date</th><th>Plan</th><th>Actual</th><th>Defects</th><th>Defect rate</th><th>Downtime (min)</th></tr></thead><tbody>${series().map((p) => `<tr><td class="name">${dm(p.d)}</td><td>${fmt(p.plan)}</td><td>${p.count ? fmt(p.actual) : '–'}</td><td>${p.count ? fmt(p.defects) : '–'}</td><td>${p.rate === null ? '–' : pct(p.rate, 2)}</td><td>${fmt(p.down)}</td></tr>`).join('')}</tbody></table></div></details>`;
}
function series() {
  const all = store.all('daily').filter((r) => !ui.line || r.lineId === ui.line);
  return Array.from({ length: 14 }, (_, i) => { const d = addDays(ui.day, i - 13), rows = all.filter((r) => r.date === d); return { d, ...summarize(rows), down: rows.reduce((s, r) => s + num(r.downtime), 0) }; });
}
function defectBars() {
  const from = addDays(ui.day, -13), sum = {};
  for (const r of store.all('daily')) if (r.date >= from && r.date <= ui.day && (!ui.line || r.lineId === ui.line)) for (const [k, n] of Object.entries(r.defects ?? {})) sum[k] = (sum[k] ?? 0) + num(n);
  const list = Object.entries(sum).filter(([, n]) => n).sort((a, b) => b[1] - a[1]), max = list[0]?.[1];
  return list.length ? `<ul class="hbars">${list.map(([k, n]) => `<li><span>${esc(k)}</span><div><i style="width:${(n / max) * 100}%"></i><b>${fmt(n)}</b></div></li>`).join('')}</ul>` : '<p class="muted">No defects entered yet.</p>';
}
export function editDaily(lineId, day) {
  const id = `${day}_${lineId}`, old = store.get('daily', id), tag = tagFor('daily', id), prev = old ?? store.all('daily').filter((r) => r.lineId === lineId && r.date < day).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const types = [...new Set([...(store.project.defectTypes ?? []), ...Object.keys(old?.defects ?? {})])];
  form({ title: `${lineName(lineId)}, ${dmy(day)}`, fields: [
    { name: 'model', label: 'Product code', value: prev?.model, half: true }, { name: 'plan', label: 'Plan', type: 'number', value: old?.plan ?? '', required: true, half: true },
    { name: 'actual', label: 'Actual (including defects)', type: 'number', value: old?.actual ?? '', half: true }, { name: 'downtime', label: 'Downtime (min)', type: 'number', value: old?.downtime ?? 0, half: true },
    ...types.map((t, i) => ({ name: `d${i}`, label: `Defects: ${t}`, type: 'number', value: old?.defects?.[t] ?? '', half: true })), { name: 'note', label: 'Notes', type: 'area', value: old?.note, rows: 2 }],
  check: (v) => { const n = types.reduce((s, _, i) => s + num(v[`d${i}`]), 0); if (n && v.actual === '') return 'Enter the actual output before entering defects.'; return n > num(v.actual) ? 'Defects are higher than the actual output.' : ''; },
  onSave: (v, force) => store.save('daily', { id, date: day, lineId, model: v.model, plan: num(v.plan), actual: v.actual === '' ? null : num(v.actual), downtime: num(v.downtime), note: v.note, defects: Object.fromEntries(types.map((t, i) => [t, num(v[`d${i}`])]).filter(([, n]) => n)) }, tag(force)),
  onDelete: old ? () => store.remove('daily', id, tag()) : null });
}

const niceMax = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= v); };
export function drawCharts(root) {
  const data = series(), target = num(store.project.defectTarget);
  const setup = (id, top, label) => {
    const svg = root.querySelector(id); if (!svg) return null;
    const W = svg.clientWidth || 340, H = 210, L = 46, R = 10, T = 14, B = 26, step = (W - L - R) / data.length, y = (v) => T + (H - T - B) * (1 - v / top);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); const every = step < 30 ? 3 : step < 56 ? 2 : 1;
    const grid = [0, 0.5, 1].map((k) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(top * k)}" y2="${y(top * k)}"/><text x="${L - 6}" y="${y(top * k) + 4}" text-anchor="end">${label(top * k)}</text>`).join('') + data.map((p, i) => ((13 - i) % every ? '' : `<text x="${L + step * (i + 0.5)}" y="${H - 7}" text-anchor="middle">${dm(p.d)}</text>`)).join('');
    return { svg, W, H, L, R, T, B, step, y, grid, x: (i) => L + step * (i + 0.5) };
  };
  const hits = (c) => data.map((_, i) => `<rect class="hit" data-i="${i}" x="${c.L + c.step * i}" y="0" width="${c.step}" height="${c.H - c.B}"/>`).join('');
  const a = setup('#c-out', niceMax(Math.max(...data.map((p) => Math.max(p.plan, p.actual)))), (v) => fmt(v));
  if (a) {
    const w = Math.min(24, a.step * 0.62), base = a.y(0);
    a.svg.innerHTML = a.grid + data.map((p, i) => { const x = a.x(i) - w / 2, y = a.y(p.actual), r = Math.min(4, w / 2, base - y); return `${p.actual ? `<path class="barf" d="M${x} ${base}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>` : ''}${p.plan ? `<line class="planl" x1="${x - 3}" x2="${x + w + 3}" y1="${a.y(p.plan)}" y2="${a.y(p.plan)}"/>` : ''}`; }).join('') + hits(a);
  }
  const b = setup('#c-rate', niceMax(Math.max(target * 1.15, ...data.map((p) => p.rate ?? 0))), (v) => pct(v, 2));
  if (b) {
    const pts = data.map((p, i) => ({ ...p, i })).filter((p) => p.rate !== null), end = pts.at(-1);
    b.svg.innerHTML = b.grid + (pts.length > 1 ? `<path class="areaf" d="M${b.x(pts[0].i)} ${b.y(0)}L${pts.map((p) => `${b.x(p.i)} ${b.y(p.rate)}`).join('L')}L${b.x(end.i)} ${b.y(0)}z"/>` : '') + (target ? `<line class="target" x1="${b.L}" x2="${b.W - b.R}" y1="${b.y(target)}" y2="${b.y(target)}"/><text x="${b.L + 4}" y="${b.y(target) - 5}">Target ${pct(target)}</text>` : '') + (pts.length ? `<path class="linef" d="M${pts.map((p) => `${b.x(p.i)} ${b.y(p.rate)}`).join('L')}"/>${pts.map((p) => `<circle class="dotf${target && p.rate > target ? ' over' : ''}" cx="${b.x(p.i)}" cy="${b.y(p.rate)}" r="${p === end ? 5 : 3.5}"/>`).join('')}` : '') + hits(b);
  }
  const tip = document.getElementById('tip');
  for (const c of [a, b]) if (c) {
    c.svg.onpointermove = (e) => { const i = e.target.dataset?.i; if (i === undefined) return; const p = data[i]; tip.innerHTML = `<b>${weekday(p.d)} ${dm(p.d)}</b><br>Plan ${fmt(p.plan)}<br>Actual ${p.count ? fmt(p.actual) : 'not entered'}<br>Defect rate ${p.rate === null ? '–' : pct(p.rate, 2)}${target ? `, target ${pct(target)}` : ''}`; tip.hidden = false; tip.style.left = `${clamp(e.clientX + 12, 8, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${Math.max(8, e.clientY - tip.offsetHeight - 12)}px`; };
    c.svg.onpointerleave = () => { tip.hidden = true; };
  }
}
