import { today, addDays } from './util.js';
// Dữ liệu tự đặt để xem thử, không phải số liệu thật.
export function sampleData() {
  const d = (n) => addDays(today(), n);
  const members = [['m1', 'Minh', 'Equipment engineering'], ['m2', 'Ha', 'Process'], ['m3', 'Tuan', 'Production'], ['m4', 'Lan', 'Quality']].map(([id, name, role]) => ({ id, name, role }));
  const tasks = [
    ['t1', 'Install component mounter 2', 'm1', -9, -1, 'doing', 80, 'high'], ['t2', 'Trial run of new model on Line B', 'm3', -4, 3, 'doing', 45, 'high'],
    ['t3', 'Finalize heat press settings', 'm2', -6, 1, 'blocked', 60, 'high'], ['t4', 'Write visual inspection standard', 'm4', -3, 2, 'doing', 50, 'normal'],
    ['t5', 'Train night shift operators', 'm3', 2, 7, 'todo', 0, 'normal'], ['t6', 'Analyze surface scratch defects', 'm4', -5, 0, 'doing', 70, 'high'],
    ['t7', 'Calibrate optical inspection machine', 'm1', 1, 4, 'todo', 0, 'normal'], ['t8', 'Update Line C flow diagram', 'm2', -12, -5, 'done', 100, 'normal'],
    ['t9', 'Order spare nozzles', 'm1', -10, -6, 'done', 100, 'normal'], ['t10', 'Assess process capability', 'm2', 4, 11, 'todo', 0, 'normal'],
  ].map(([id, title, memberId, s, e, status, progress, priority]) => ({ id, title, memberId, start: d(s), end: d(e), status, progress, priority, important: ['t1', 't3', 't10'].includes(id) ? 'high' : 'low', blocker: id === 't3' ? 'Waiting for lab measurements' : '', note: '' }));
  const updates = [['m1', 't1', 0, 80, 'Conveyor aligned, speed test remaining', ''], ['m3', 't2', 0, 45, 'Ran the first 400 panels', ''], ['m2', 't3', 0, 60, 'Tested 3 temperature levels', 'Waiting for lab measurements'], ['m4', 't6', -1, 70, 'Narrowed the defect down to tray loading', ''],
    ['m2', 't8', -11, 25, 'Collected the current drawings', ''], ['m2', 't8', -8, 60, 'Walked the line with production', ''], ['m2', 't8', -5, 100, 'Released the new diagram', ''], ['m1', 't9', -9, 30, 'Asked two suppliers for prices', ''], ['m1', 't9', -6, 100, 'Order placed', ''],
    ['m1', 't1', -7, 20, 'Cleared the floor area', ''], ['m1', 't1', -3, 55, 'Machine unpacked and leveled', ''], ['m2', 't3', -4, 25, 'Listed the settings to test', ''], ['m2', 't3', -2, 45, 'Ran the first test batch', ''], ['m4', 't6', -4, 20, 'Sorted 200 scrapped panels', ''], ['m4', 't4', -2, 30, 'Drafted the photo guide', ''], ['m3', 't2', -2, 20, 'Prepared the fixtures', '']]
    .map(([memberId, taskId, n, progress, done, issue]) => ({ id: `${d(n)}_${memberId}_${taskId}`, date: d(n), memberId, taskId, progress, done, issue }));
  return { settings: [{ id: 'project', name: 'Sample project' }], members, tasks, updates };
}
