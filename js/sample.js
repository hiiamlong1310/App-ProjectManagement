import { today, addDays, isWeekend } from './util.js';
import { vietnam, holidayOn } from './holidays.js';
// Dữ liệu tự đặt để xem thử, không phải số liệu thật.
export function sampleData() {
  const d = (n) => addDays(today(), n), ago = (minutes) => new Date(Date.now() - minutes * 6e4).toISOString(), DAY = 1440;
  const members = [['m1', 'Minh', 'Equipment engineering'], ['m2', 'Ha', 'Process'], ['m3', 'Tuan', 'Production'], ['m4', 'Lan', 'Quality']].map(([id, name, role]) => ({ id, name, role }));
  // Việc nhỏ: [tên, người khác đang giữ, hạn riêng, đã xong cách đây mấy ngày]. % của công việc bằng tỉ lệ việc nhỏ đã xong.
  const subs = {
    t1: [['Clear the floor area', '', '', 7], ['Unpack and level the machine', '', '', 3], ['Connect power and air', 'm3', '', 2], ['Align the conveyor', '', '', 1], ['Run the speed test']],
    t3: [['List the settings to test', '', '', 4], ['Run the first test batch', '', '', 2], ['Test 3 temperature levels', '', '', 1], ['Get the lab measurements', 'm4', 1], ['Write the final settings']],
    t4: [['Draft the photo guide', '', '', 2], ['Collect good and bad samples', 'm3', '', 1], ['Take photos of the samples', 'm1', 1], ['Review with production', '', 2]],
    t7: [['Book the calibration kit', '', 1], ['Clean the lenses'], ['Compare with the reference board', '', 4]],
  };
  const tags = { t1: ['Line B', 'Installation'], t2: ['Line B', 'New model'], t3: ['New model'], t4: ['Audit', 'Quality'], t5: ['Training'], t6: ['Quality'], t7: ['Installation', 'Quality'], t8: ['Audit'], t10: ['Audit', 'New model', 'Quality'] };
  // Số giờ cần để làm xong. t10 và t9 để trống, như việc chưa ai ước lượng.
  const need = { t1: 25, t2: 45, t3: 31.5, t4: 16, t5: 10, t6: 19.5, t7: 8, t8: 10 };
  const sub = (owner) => ([title, memberId = '', end = '', done = ''], i) => ({ id: `s${i + 1}`, title, memberId, end: end === '' ? '' : d(end), done: done !== '', ...(done === '' ? {} : { doneBy: memberId || owner, doneAt: ago(done * DAY) }) });
  const tasks = [
    ['t1', 'Install component mounter 2', 'm1', -9, -1, 'doing', 80, 'high'], ['t2', 'Trial run of new model on Line B', 'm3', -4, 3, 'doing', 45, 'high'],
    ['t3', 'Finalize heat press settings', 'm2', -6, 1, 'blocked', 60, 'high'], ['t4', 'Write visual inspection standard', 'm4', -3, 2, 'doing', 50, 'normal'],
    ['t5', 'Train night shift operators', 'm3', 2, 7, 'todo', 0, 'normal'], ['t6', 'Analyze surface scratch defects', 'm4', -5, 0, 'doing', 70, 'high'],
    ['t7', 'Calibrate optical inspection machine', 'm1', 1, 4, 'todo', 0, 'normal'], ['t8', 'Update Line C flow diagram', 'm2', -12, -5, 'done', 100, 'normal'],
    ['t9', 'Order spare nozzles', 'm1', -10, -6, 'done', 100, 'normal'], ['t10', 'Assess process capability', 'm2', 4, 11, 'todo', 0, 'normal'],
  ].map(([id, title, memberId, s, e, status, progress, priority]) => ({ id, title, memberId, start: d(s), end: d(e), status, progress, priority, important: ['t1', 't3', 't10'].includes(id) ? 'high' : 'low', blocker: id === 't3' ? 'Waiting for lab measurements' : '', note: '', ...(need[id] ? { need: need[id] * 60 } : {}), ...(tags[id] ? { tags: tags[id] } : {}), ...(subs[id] ? { subs: subs[id].map(sub(memberId)) } : {}),
    ...(id === 't3' ? { asks: { dates: { by: 'm2', at: ago(8), start: d(-6), end: d(4), why: 'The lab needs three more days' } } } : {}) }));
  const updates = [['m1', 't1', 0, 80, 'Conveyor aligned, speed test remaining', ''], ['m3', 't2', 0, 45, 'Ran the first 400 panels', ''], ['m2', 't3', 0, 60, 'Tested 3 temperature levels', 'Waiting for lab measurements'], ['m4', 't6', -1, 70, 'Narrowed the defect down to tray loading', ''],
    ['m2', 't8', -11, 25, 'Collected the current drawings', ''], ['m2', 't8', -8, 60, 'Walked the line with production', ''], ['m2', 't8', -5, 100, 'Released the new diagram', ''], ['m1', 't9', -9, 30, 'Asked two suppliers for prices', ''], ['m1', 't9', -6, 100, 'Order placed', ''],
    ['m1', 't1', -7, 20, 'Cleared the floor area', ''], ['m1', 't1', -3, 55, 'Machine unpacked and leveled', ''], ['m2', 't3', -4, 25, 'Listed the settings to test', ''], ['m2', 't3', -2, 45, 'Ran the first test batch', ''], ['m4', 't6', -4, 20, 'Sorted 200 scrapped panels', ''], ['m4', 't4', -2, 30, 'Drafted the photo guide', ''], ['m3', 't2', -2, 20, 'Prepared the fixtures', '']]
    .map(([memberId, taskId, n, progress, done, issue]) => ({ id: `${d(n)}_${memberId}_${taskId}`, date: d(n), memberId, taskId, progress, done, issue }));
  // Lịch theo giờ: [người, ngày làm việc thứ mấy tính từ hôm nay, việc, từ giờ, tới giờ, việc nhỏ]. Ngày trước và sau hôm nay chỉ rơi vào ngày làm việc.
  const year = Number(today().slice(0, 4)), off = [...vietnam(year - 1), ...vietnam(year), ...vietnam(year + 1)];
  const workday = (n) => { const step = Math.sign(n); let day = 0; for (let k = 0; k !== n;) { day += step; if (!isWeekend(d(day)) && !holidayOn(d(day), off)) k += step; } return d(day); };
  const plans = [...[
    ['m1', -5, 't9', 9, 11], ['m1', -5, 't1', 13, 17], ['m1', -4, 't1', 8, 12], ['m1', -4, 't1', 13, 16], ['m1', -3, 't1', 8.5, 11.5], ['m1', -2, 't1', 9, 12], ['m1', -2, 't1', 13, 15], ['m1', -1, 't1', 8, 10.5],
    ['m2', -5, 't8', 8, 12], ['m2', -5, 't8', 13, 17], ['m2', -4, 't8', 9, 12], ['m2', -4, 't3', 13, 17], ['m2', -3, 't3', 8, 12], ['m2', -3, 't3', 13, 18.5], ['m2', -2, 't3', 8.5, 12], ['m2', -1, 't3', 9, 12], ['m2', -1, 't3', 13, 16],
    ['m3', -4, 't2', 9, 12], ['m3', -4, 't2', 13, 17], ['m3', -3, 't2', 8, 12], ['m3', -3, 't1', 13, 15, 's3'], ['m3', -2, 't2', 8, 12], ['m3', -2, 't2', 13, 20], ['m3', -1, 't2', 13, 17],
    ['m4', -5, 't6', 8, 12], ['m4', -4, 't6', 13, 17], ['m4', -3, 't6', 9, 12], ['m4', -3, 't4', 13, 16], ['m4', -2, 't4', 9, 11.5], ['m4', -1, 't6', 8, 12], ['m4', -1, 't4', 13, 15],
    ['m1', 0, 't1', 8.5, 11], ['m1', 0, 't4', 13, 14.5, 's3'], ['m1', 0, 't1', 15, 16], ['m2', 0, 't3', 8, 10], ['m2', 0, 't3', 13.5, 17], ['m3', 0, 't2', 9, 12], ['m3', 0, 't2', 13, 16.5], ['m3', 0, 't5', 17, 19], ['m4', 0, 't4', 8, 9.5], ['m4', 0, 't6', 9.5, 12], ['m4', 0, 't6', 13, 15], ['m4', 0, 't3', 15.5, 16.5, 's4'],
    ['m1', 1, 't7', 9, 12], ['m1', 2, 't7', 13, 16], ['m2', 1, 't3', 8, 11], ['m3', 1, 't2', 8, 12], ['m3', 1, 't2', 13, 15], ['m3', 2, 't5', 9, 12], ['m4', 1, 't4', 9, 12],
  ].map(([memberId, n, task, from, to, part], i) => ({ memberId, date: n ? workday(n) : d(0), slot: { id: `b${i + 1}`, task, from: from * 60, to: to * 60, ...(part ? { sub: part } : {}) } })).reduce((days, { slot, date, memberId }) => { const id = `${date}_${memberId}`; if (!days.has(id)) days.set(id, { id, date, memberId, slots: [] }); days.get(id).slots.push(slot); return days; }, new Map()).values()];
  const url = (file) => `https://example.com/docs/${file}`;
  const library = [
    ['l01', '', 'Equipment', '', 'Manuals, checklists and settings for every machine.'],
    ['l02', 'l01', 'Component mounter 2'], ['l03', 'l02', 'Installation manual', 'mounter-2-installation.pdf', 'Read chapter 4 before you level the machine.'], ['l04', 'l02', 'Maintenance checklist', 'mounter-2-checklist.xlsx'], ['l05', 'l02', 'Speed test video', 'speed-test.mp4'],
    ['l06', 'l01', 'Heat press'], ['l07', 'l06', 'Temperature settings', 'heat-press-settings.xlsx', 'Approved settings for each model.', { ask: { kind: 'edit', by: 'm2', at: ago(200), set: { note: 'Approved settings for each model. New levels are on sheet 2.', links: [url('heat-press-settings.xlsx'), url('heat-press-trial.pdf')] } } }], ['l08', 'l06', 'Operating manual', 'heat-press-manual.pdf'],
    ['l10', '', 'Quality', '', 'Standards and reports used on every line.'], ['l11', 'l10', 'Visual inspection standard', 'visual-inspection.docx'], ['l12', 'l10', 'Scratch limit samples', ['scratch-limits.pdf', 'scratch-photos.zip']], ['l13', 'l10', 'Defect reports', 'defects.xlsx'],
    ['l20', '', 'Training'], ['l21', 'l20', 'Night shift operators', 'night-shift.pptx'], ['l22', 'l20', 'Safety rules', 'safety-rules.pdf'],
    ['l30', '', 'Line B'], ['l31', 'l30', 'Process flow', 'line-b-flow.pdf'], ['l32', 'l30', 'Setup sheet', 'line-b-setup.xlsx', '', { by: 'm3', updatedBy: 'm3', ask: { kind: 'add', by: 'm3', at: ago(180) } }],
  ].map(([id, parent, name, files = '', note = '', more], i) => ({ id, parent, name, note, links: [files].flat().filter(Boolean).map(url), by: 'm1', updatedBy: 'm1', updatedAt: ago((i % 9) * DAY + 300), ...more }));
  const notices = [
    ['ask', 'm2', 't3', 8, { title: 'Finalize heat press settings', ask: 'dates', askAt: '' }], ['sub', 'm4', 't4', 35, { title: 'Write visual inspection standard', sub: 'Take photos of the samples', n: 1, end: d(1) }],
    ['blocked', 'm2', 't3', 130, { title: 'Finalize heat press settings', why: 'Waiting for lab measurements', who: 'm2' }], ['lib-ask', 'm3', 'l32', 180, { title: 'Setup sheet' }], ['lib-ask', 'm2', 'l07', 200, { title: 'Temperature settings' }],
    ['late', '', 't1', 420, { title: 'Install component mounter 2', who: 'm1', end: d(-1), read: ago(300) }], ['changed', 'm3', 't7', DAY, { title: 'Calibrate optical inspection machine', was: { end: d(3) }, now: { end: d(4) }, read: ago(900) }],
    ['assigned', 'm3', 't7', 3 * DAY, { title: 'Calibrate optical inspection machine', end: d(3), read: ago(3 * DAY) }], ['done', 'm2', 't8', 5 * DAY, { title: 'Update Line C flow diagram', who: 'm2', read: ago(4 * DAY) }],
  ].map(([kind, by, ref, minutes, more], i) => ({ id: `n${i + 1}`, to: 'm1', kind, by, ref, at: ago(minutes), ...more, ...(kind === 'ask' ? { askAt: tasks.find((t) => t.id === ref).asks.dates.at } : {}) }));
  return { settings: [{ id: 'project', name: 'Sample project' }], members, tasks, updates, library, plans, notices };
}
