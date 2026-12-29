import { today, addDays, parse } from './util.js';
// Dữ liệu tự đặt để xem thử, không phải số liệu thật.
export function sampleData() {
  const d = (n) => addDays(today(), n);
  const members = [['m1', 'Minh', 'Equipment engineering'], ['m2', 'Ha', 'Process'], ['m3', 'Tuan', 'Production'], ['m4', 'Lan', 'Quality']].map(([id, name, role]) => ({ id, name, role }));
  const lines = [['l1', 'Line A'], ['l2', 'Line B'], ['l3', 'Line C']].map(([id, name]) => ({ id, name }));
  const tasks = [
    ['t1', 'Install component mounter 2', 'm1', -9, -1, 'doing', 80, 'high'], ['t2', 'Trial run of new model on Line B', 'm3', -4, 3, 'doing', 45, 'high'],
    ['t3', 'Finalize heat press settings', 'm2', -6, 1, 'blocked', 60, 'high'], ['t4', 'Write visual inspection standard', 'm4', -3, 2, 'doing', 50, 'normal'],
    ['t5', 'Train night shift operators', 'm3', 2, 7, 'todo', 0, 'normal'], ['t6', 'Analyze surface scratch defects', 'm4', -5, 0, 'doing', 70, 'high'],
    ['t7', 'Calibrate optical inspection machine', 'm1', 1, 4, 'todo', 0, 'normal'], ['t8', 'Update Line C flow diagram', 'm2', -12, -5, 'done', 100, 'low'],
    ['t9', 'Order spare nozzles', 'm1', -10, -6, 'done', 100, 'normal'], ['t10', 'Assess process capability', 'm2', 4, 11, 'todo', 0, 'normal'],
  ].map(([id, title, memberId, s, e, status, progress, priority]) => ({ id, title, memberId, start: d(s), end: d(e), status, progress, priority, note: '' }));
  const updates = [['m1', 't1', 0, 80, 'Conveyor aligned, speed test remaining', ''], ['m3', 't2', 0, 45, 'Ran the first 400 panels', ''], ['m2', 't3', 0, 60, 'Tested 3 temperature levels', 'Waiting for lab measurements'], ['m4', 't6', -1, 70, 'Narrowed the defect down to tray loading', '']]
    .map(([memberId, taskId, n, progress, done, issue]) => ({ id: `${d(n)}_${memberId}_${taskId}`, date: d(n), memberId, taskId, progress, done, issue }));
  const eq = [['Solder paste printer', 'l1', 4, 10], ['Mounter 1', 'l1', 27, 10], ['Reflow oven', 'l1', 50, 10], ['Optical inspection', 'l1', 73, 10], ['Solder paste printer', 'l2', 4, 41], ['Mounter 2', 'l2', 27, 41], ['Reflow oven', 'l2', 50, 41], ['Optical inspection', 'l2', 73, 41], ['Cutter', 'l3', 4, 72], ['Heat press', 'l3', 27, 72], ['Electrical test', 'l3', 50, 72], ['Packing', 'l3', 73, 72]];
  const equipment = eq.map(([name, lineId, x, y], i) => ({ id: `e${i + 1}`, code: `EQ-${String(i + 1).padStart(2, '0')}`, name, lineId, x, y, w: 20, h: 19 }));
  const eqlog = equipment.map((e) => ({ id: `${d(-14)}_${e.id}`, date: d(-14), equipmentId: e.id, status: 'run', note: '' }));
  for (const [id, n, status, note] of [['e6', 0, 'setup', 'Changing over to new model'], ['e10', 0, 'stop', 'Temperature sensor fault'], ['e4', -1, 'maint', 'Scheduled maintenance'], ['e4', 0, 'run', '']]) eqlog.push({ id: `${d(n)}_${id}`, date: d(n), equipmentId: id, status, note });
  const daily = [], plan = { l1: 1200, l2: 900, l3: 1500 };
  for (let n = -13; n <= 5; n++) {
    if (parse(d(n)).getDay() === 0) continue;
    lines.forEach((l, i) => {
      const k = (Math.abs(n) * 7 + i * 5) % 11, r = { id: `${d(n)}_${l.id}`, date: d(n), lineId: l.id, model: ['MD-100', 'MD-220', 'MD-310'][i], plan: plan[l.id], actual: null, defects: {}, downtime: 0, note: '' };
      if (n <= 0) { r.actual = Math.round(plan[l.id] * (0.88 + k * 0.012)); r.defects = { 'Scratch': 3 + (k % 6), 'Misalignment': 2 + (k % 4), 'Open solder joint': k % 5, 'Contamination': (k * 3) % 4 }; r.downtime = (k * 7) % 45; }
      if (n === 0 && l.id === 'l3') Object.assign(r, { actual: 1080, downtime: 95, note: 'Stopped by heat press fault', defects: { 'Scratch': 12, 'Misalignment': 4, 'Open solder joint': 5, 'Contamination': 2 } });
      daily.push(r);
    });
  }
  return { settings: [{ id: 'project', name: 'Sample project', defectTypes: ['Scratch', 'Misalignment', 'Open solder joint', 'Contamination'], defectTarget: 1.2 }], members, lines, tasks, updates, equipment, eqlog, daily };
}
