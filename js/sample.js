import { today, addDays, parse } from './util.js';
// Dữ liệu tự đặt để xem thử, không phải số liệu thật.
export function sampleData() {
  const d = (n) => addDays(today(), n);
  const members = [['m1', 'Minh', 'Kỹ thuật thiết bị'], ['m2', 'Hà', 'Quy trình'], ['m3', 'Tuấn', 'Sản xuất'], ['m4', 'Lan', 'Chất lượng']].map(([id, name, role]) => ({ id, name, role }));
  const lines = [['l1', 'Line A'], ['l2', 'Line B'], ['l3', 'Line C']].map(([id, name]) => ({ id, name }));
  const tasks = [
    ['t1', 'Lắp đặt máy gắn linh kiện 2', 'm1', -9, -1, 'doing', 80, 'high'], ['t2', 'Chạy thử Line B với mã mới', 'm3', -4, 3, 'doing', 45, 'high'],
    ['t3', 'Chốt thông số ép nhiệt', 'm2', -6, 1, 'blocked', 60, 'high'], ['t4', 'Viết tiêu chuẩn kiểm tra ngoại quan', 'm4', -3, 2, 'doing', 50, 'normal'],
    ['t5', 'Đào tạo công nhân ca đêm', 'm3', 2, 7, 'todo', 0, 'normal'], ['t6', 'Phân tích lỗi xước bề mặt', 'm4', -5, 0, 'doing', 70, 'high'],
    ['t7', 'Hiệu chuẩn máy kiểm tra quang học', 'm1', 1, 4, 'todo', 0, 'normal'], ['t8', 'Cập nhật sơ đồ dòng chảy Line C', 'm2', -12, -5, 'done', 100, 'low'],
    ['t9', 'Đặt dự phòng đầu hút', 'm1', -10, -6, 'done', 100, 'normal'], ['t10', 'Đánh giá năng lực công đoạn', 'm2', 4, 11, 'todo', 0, 'normal'],
  ].map(([id, title, memberId, s, e, status, progress, priority]) => ({ id, title, memberId, start: d(s), end: d(e), status, progress, priority, note: '' }));
  const updates = [['m1', 't1', 0, 80, 'Căn chỉnh xong băng tải, còn chạy thử tốc độ', ''], ['m3', 't2', 0, 45, 'Chạy 400 tấm đầu tiên', ''], ['m2', 't3', 0, 60, 'Đã thử 3 mức nhiệt', 'Chờ kết quả đo từ phòng thí nghiệm'], ['m4', 't6', -1, 70, 'Khoanh vùng lỗi ở khâu xếp khay', '']]
    .map(([memberId, taskId, n, progress, done, issue]) => ({ id: `${d(n)}_${memberId}_${taskId}`, date: d(n), memberId, taskId, progress, done, issue }));
  const eq = [['Máy in kem hàn', 'l1', 4, 10], ['Máy gắn 1', 'l1', 27, 10], ['Lò nung', 'l1', 50, 10], ['Kiểm tra quang học', 'l1', 73, 10], ['Máy in kem hàn', 'l2', 4, 41], ['Máy gắn 2', 'l2', 27, 41], ['Lò nung', 'l2', 50, 41], ['Kiểm tra quang học', 'l2', 73, 41], ['Máy cắt', 'l3', 4, 72], ['Máy ép nhiệt', 'l3', 27, 72], ['Kiểm tra điện', 'l3', 50, 72], ['Đóng gói', 'l3', 73, 72]];
  const equipment = eq.map(([name, lineId, x, y], i) => ({ id: `e${i + 1}`, code: `TB-${String(i + 1).padStart(2, '0')}`, name, lineId, x, y, w: 20, h: 19 }));
  const eqlog = equipment.map((e) => ({ id: `${d(-14)}_${e.id}`, date: d(-14), equipmentId: e.id, status: 'run', note: '' }));
  for (const [id, n, status, note] of [['e6', 0, 'setup', 'Đổi sang mã mới'], ['e10', 0, 'stop', 'Lỗi cảm biến nhiệt'], ['e4', -1, 'maint', 'Bảo trì định kỳ'], ['e4', 0, 'run', '']]) eqlog.push({ id: `${d(n)}_${id}`, date: d(n), equipmentId: id, status, note });
  const daily = [], plan = { l1: 1200, l2: 900, l3: 1500 };
  for (let n = -13; n <= 5; n++) {
    if (parse(d(n)).getDay() === 0) continue;
    lines.forEach((l, i) => {
      const k = (Math.abs(n) * 7 + i * 5) % 11, r = { id: `${d(n)}_${l.id}`, date: d(n), lineId: l.id, model: ['MD-100', 'MD-220', 'MD-310'][i], plan: plan[l.id], actual: null, defects: {}, downtime: 0, note: '' };
      if (n <= 0) { r.actual = Math.round(plan[l.id] * (0.88 + k * 0.012)); r.defects = { 'Xước': 3 + (k % 6), 'Lệch vị trí': 2 + (k % 4), 'Hở mối hàn': k % 5, 'Bẩn': (k * 3) % 4 }; r.downtime = (k * 7) % 45; }
      if (n === 0 && l.id === 'l3') Object.assign(r, { actual: 1080, downtime: 95, note: 'Dừng do máy ép nhiệt', defects: { 'Xước': 12, 'Lệch vị trí': 4, 'Hở mối hàn': 5, 'Bẩn': 2 } });
      daily.push(r);
    });
  }
  return { settings: [{ id: 'project', name: 'Dự án mẫu', defectTypes: ['Xước', 'Lệch vị trí', 'Hở mối hàn', 'Bẩn'], defectTarget: 1.2 }], members, lines, tasks, updates, equipment, eqlog, daily };
}
