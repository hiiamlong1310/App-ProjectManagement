import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShareLink, encodeShareUrl } from '../js/link.js';
import { applyProgress, applyStatus, askFor, settle, levelOf, PRIORITIES, IMPORTANCE } from '../js/model.js';
import { GraphAdapter } from '../js/adapters/graph.js';
import { explain, checkConfig } from '../js/auth.js';
import { access, canUpdate, isManager, canCreate, hasExtras, oldDatabase } from '../js/access.js';
import { splitLinks, safeLink, fileKind, plain, weekNo, isWeekend, dates, addDays } from '../js/util.js';
import { vietnam, holidays, holidayOn, missingYear, saveHolidays } from '../js/holidays.js';
import { store } from '../js/store.js';
import { workDays, track, progressOn, curve, load, busy, deadlines, habit } from '../js/stats.js';

const L = 'https://contoso-my.sharepoint.com/:f:/p/an/IgAbc';
test('link: nhận thư mục, bỏ email, tách link dán lặp', () => {
  const r = parseShareLink(`${L}?email=a%40b.com&e=XyZttps://contoso-my.sharepoint.com/:f:/p/an/IgAbc?e=XyZ`);
  assert.deepEqual(r, { ok: true, url: `${L}?e=XyZ`, personal: true });
  assert.equal(parseShareLink(`${L}?e=1 ${L}?e=1`).url, `${L}?e=1`);
});
test('link: từ chối link sai', () => {
  for (const x of ['', 'abc', 'javascript:alert(1)', 'https://evil.com/?x=.sharepoint.com', 'https://sharepoint.com.evil.com/:f:/x', 'https://contoso.sharepoint.com/:x:/s/a/b']) assert.equal(parseShareLink(x).ok, false, x);
});
test('mã hóa link theo Graph', () => { const e = encodeShareUrl(L); assert.match(e, /^u![A-Za-z0-9_-]+$/); assert.equal(Buffer.from(e.slice(2), 'base64url').toString(), L); });
test('tiến độ và trạng thái đi cùng nhau', () => {
  const t = { status: 'todo', progress: 0 };
  assert.equal(applyProgress(t, 100).status, 'done'); assert.equal(applyProgress(t, 40, true).status, 'blocked'); assert.equal(applyProgress(t, 0).status, 'todo');
  assert.equal(applyStatus({ status: 'done', progress: 100 }, 'doing').progress, 90); assert.equal(applyStatus(t, 'done').progress, 100);
});
test('Graph: đọc, ghi, chặn ghi đè (máy chủ giả)', async () => {
  const files = new Map(); let v = 0; const sent = [];
  const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
  globalThis.fetch = async (url, init = {}) => {
    url = String(url); sent.push([url, init.headers?.Authorization]);
    if (url.includes('/shares/')) return reply(200, { id: 'root', name: 'data', folder: {}, parentReference: { driveId: 'd' } });
    if (url.startsWith('https://dl/')) return reply(200, files.get(url.slice(11)).body);
    let m = url.match(/:\/(\w+):\/children/);
    if (m) return reply(200, { value: [...files].filter(([k]) => k.startsWith(`${m[1]}/`)).map(([k, f]) => ({ name: k.split('/')[1], file: {}, eTag: f.eTag, '@microsoft.graph.downloadUrl': `https://dl/${k}` })) });
    m = url.match(/:\/(\w+\/[\w-]+\.json)(:\/content)?$/); const cur = files.get(m[1]);
    if (init.method === 'PUT') { if (init.headers['If-Match'] && cur?.eTag !== init.headers['If-Match']) return reply(412, {}); files.set(m[1], { body: JSON.parse(init.body), eTag: `v${++v}` }); return reply(200, { eTag: `v${v}` }); }
    if (init.method === 'DELETE') { files.delete(m[1]); return reply(204); }
    return cur ? reply(200, { eTag: cur.eTag }) : reply(404, {});
  };
  const open = () => GraphAdapter.open(async () => 'T', L), a = await open(), b = await open();
  const t1 = await a.put('tasks', 'x', { id: 'x', n: 1 });
  const seen = (await b.list('tasks')).records[0]; assert.equal(seen.data.n, 1);
  await a.put('tasks', 'x', { id: 'x', n: 2 }, t1);
  await assert.rejects(b.put('tasks', 'x', { id: 'x', n: 3 }, seen.tag), { name: 'ConflictError' });
  await assert.rejects(b.put('tasks', 'x', { id: 'x', n: 3 }), { name: 'ConflictError' });
  await b.put('tasks', 'x', { id: 'x', n: 4 }, null); assert.equal((await a.list('tasks')).records[0].data.n, 4);
  assert.ok(sent.filter(([u]) => u.startsWith('https://dl/')).every(([, auth]) => !auth), 'không gửi token tới downloadUrl');
});
test('đăng nhập: báo lỗi đúng nguyên nhân', () => {
  const net = 'AuthRetryableFetchError';
  assert.match(explain({ name: net, status: 500, message: 'Database error saving new user' }), /schema\.sql/); assert.match(explain({ name: net, status: 500, message: 'Error sending magic link email' }), /SMTP/);
  assert.match(explain({ name: net, status: 540, message: 'x' }), /paused/); assert.match(explain({ name: net, status: 0, message: 'Failed to fetch' }), /Could not reach/); assert.match(explain({ message: 'TypeError: Failed to fetch' }), /Could not reach/);
  assert.match(explain({ code: 'otp_expired', status: 403 }), /expired/); assert.equal(explain({ code: '42501', status: 403, message: 'Only an admin can manage accounts.' }), 'Only an admin can manage accounts.');
});
test('đăng nhập: không nhận khóa bí mật', () => {
  const jwt = (role) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`, url = 'https://abc.supabase.co';
  for (const key of ['sb_publishable_a', jwt('anon')]) assert.equal(checkConfig({ url, key }), ''); for (const key of ['sb_secret_a', jwt('service_role')]) assert.match(checkConfig({ url, key }), /secret key/);
  assert.match(checkConfig({ url: 'http://abc.supabase.co', key: 'a' }), /not valid/);
});
test('quyền: member chỉ cập nhật việc của mình', () => {
  Object.assign(access, { role: 'member', memberId: 'm1' }); assert.equal(isManager(), false); assert.equal(canUpdate({ memberId: 'm1' }), true); assert.equal(canUpdate({ memberId: 'm2' }), false); assert.equal(canUpdate({ memberId: '' }), false);
  Object.assign(access, { role: 'supervisor' }); assert.equal(canUpdate({ memberId: 'm2' }), true); Object.assign(access, { role: 'admin', memberId: '' });
});
test('link đính kèm: chỉ nhận http và https', () => {
  assert.deepEqual(splitLinks(' https://a.com/x \n\nhttps://a.com/x https://b.com '), ['https://a.com/x', 'https://b.com']); assert.equal(splitLinks('').length, 0);
  for (const x of ['javascript:alert(1)', 'data:text/html,x', 'abc', 'file:///c:/a']) assert.equal(safeLink(x), '');
});
test('xin duyệt: member đổi ngày hoặc giao người khác thì thành yêu cầu', () => {
  const t = { id: 't', title: 'A', memberId: 'me', start: '2026-01-01', end: '2026-01-05', asks: { remove: { by: 'me', at: 'x' } } }, same = { title: 'B', memberId: 'me', start: t.start, end: t.end, why: '' };
  assert.deepEqual(askFor(t, same, 'me', 'now'), { ...t, title: 'B' });
  const a = askFor(t, { ...same, end: '2026-01-09', memberId: 'b', why: 'late' }, 'me', 'now');
  assert.deepEqual([a.end, a.memberId, a.title, 'why' in a], ['2026-01-05', 'me', 'B', false]); assert.deepEqual(a.asks, { remove: { by: 'me', at: 'x' }, dates: { by: 'me', at: 'now', start: '2026-01-01', end: '2026-01-09', why: 'late' }, assign: { by: 'me', at: 'now', to: 'b' } });
  assert.deepEqual(settle(a, { memberId: 'me', start: t.start, end: '2026-02-01' }).asks, { remove: a.asks.remove, assign: a.asks.assign }); assert.deepEqual(Object.keys(settle(a, { memberId: 'c', start: t.start, end: t.end }).asks), ['remove', 'dates']);
});
test('link: nhận đúng loại file, chỉ đọc địa chỉ', () => {
  const sp = 'https://contoso.sharepoint.com', cases = {
    [`${sp}/:x:/s/a/Eab?e=1`]: 'Excel', [`${sp}/:w:/r/s/a/Eab`]: 'Word', [`${sp}/:p:/g/personal/x/E`]: 'PowerPoint', [`${sp}/:b:/s/a/E`]: 'PDF', [`${sp}/:f:/s/a/E`]: 'Folder', [`${sp}/:u:/s/a/E`]: 'File', [`${sp}/:z:/s/a/E`]: 'File',
    [`${sp}/s/a/_layouts/15/Doc.aspx?sourcedoc=%7B1%7D&file=Plan%202.xlsm&action=default`]: 'Excel', [`${sp}/s/a/Docs/Forms/AllItems.aspx?id=%2Fs%2Fa%2FDocs%2FLine%20B`]: 'Folder', [`${sp}/s/a/Docs/Forms/AllItems.aspx?id=%2Fs%2Fa%2FDocs%2Fr.pdf&parent=x`]: 'PDF',
    'https://a.com/d/B%C3%A1o.PDF#page=2': 'PDF', 'https://a.com/x.dwg?dl=1': 'CAD', 'https://a.com/x.zip': 'ZIP', 'https://a.com/x.jpg': 'Image', 'https://docs.google.com/spreadsheets/d/1/edit': 'Google Sheet', 'https://drive.google.com/drive/folders/1': 'Folder', 'https://drive.google.com/file/d/1/view': 'File',
    'https://www.a.com/abc': 'Web page', 'https://a.com': 'Web page', 'https://a.com/v1.25': 'Web page', 'https://a.com/%E0%A4%A.docx': 'Word',
  };
  for (const [u, label] of Object.entries(cases)) assert.equal(fileKind(u).label, label, u);
  assert.equal(fileKind('https://a.com/d/B%C3%A1o%20c%C3%A1o.pdf').name, 'Báo cáo.pdf'); assert.equal(fileKind('https://www.a.com/abc').name, 'a.com');
});
test('mức Priority, Important và tìm tên không dấu', () => {
  assert.deepEqual(['high', 'normal', 'low', undefined].map((x) => levelOf(PRIORITIES, x)), ['high', 'normal', 'normal', 'normal']); assert.deepEqual(['high', undefined].map((x) => levelOf(IMPORTANCE, x)), ['high', 'low']);
  assert.equal(plain('Lắp Đồ gá'), 'lap do ga'); assert.equal(plain('Lắp'.normalize('NFD')), 'lap');
});
test('cơ sở dữ liệu bản cũ: member chưa tạo được việc, admin được nhắc', () => {
  Object.assign(access, { role: 'member', memberId: 'm1', email: 'a@b.c' }); assert.equal(canCreate(), false); access.schema = 2; assert.deepEqual([canCreate(), hasExtras()], [true, false]); access.schema = 3; assert.equal(hasExtras(), true);
  access.role = 'admin'; assert.equal(oldDatabase(), false); delete access.schema; assert.equal(oldDatabase(), true); assert.equal(canCreate(), true); Object.assign(access, { memberId: '', email: '' }); assert.equal(oldDatabase(), false);
});
test('tuần bắt đầu từ thứ Hai, số tuần theo ISO 8601', () => {
  const cases = { '2026-01-01': 1, '2026-12-27': 52, '2026-12-28': 53, '2027-01-03': 53, '2027-01-04': 1, '2027-12-31': 52, '2028-01-02': 52, '2028-01-03': 1, '2024-12-30': 1 };
  for (const [d, n] of Object.entries(cases)) assert.equal(weekNo(d), n, d);
  assert.deepEqual(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map(isWeekend), [false, true, true, false]);
  assert.deepEqual([dates('2027-02-04', '2027-02-10'), dates('2026-12-28', '2027-01-03'), dates('2027-04-16', '2027-04-16')], ['4 – 10 Feb', '28 Dec – 3 Jan', '16 Apr']);
});
test('ngày lễ Việt Nam có sẵn, sửa được, thêm từng năm', async () => {
  const count = (y) => vietnam(y).reduce((n, x) => { let k = 1; for (let d = x.start; d < x.end; d = addDays(d, 1)) k++; return n + k; }, 0);
  for (let y = 2026; y <= 2035; y++) { const l = vietnam(y); assert.equal(l.length, y === 2026 ? 6 : 7, y); assert.ok(l.every((x, i) => x.start <= x.end && x.start.startsWith(y) && x.id === `vn-${x.start}` && (!i || l[i - 1].end < x.start)), y); assert.ok(count(y) >= 12, y); }
  assert.deepEqual(vietnam(2036), []);
  const box = new Map(), real = { get: store.get, save: store.save, refresh: store.refresh }; let fresh = 0;
  Object.assign(store, { get: (c, id) => box.get(id), save: async (c, r) => { box.set(r.id, r); return r; }, refresh: async () => { fresh++; } });
  try {
    assert.equal(holidays().length, 13); assert.equal(holidayOn('2027-02-06').name, 'Lunar New Year (Tet)'); assert.equal(holidayOn('2027-02-11'), undefined); assert.equal(missingYear('2026'), '2028');
    await saveHolidays((l) => [...l, ...vietnam(2028)]); assert.equal(holidays().length, 20); assert.equal(missingYear('2026'), '2029');
    await saveHolidays((l) => l.filter((x) => x.id !== 'vn-2027-01-01').concat({ id: 'h1', start: '2026-12-31', end: '2026-12-31', name: 'Company day', note: '' }), true); assert.equal(fresh, 1); assert.equal(holidayOn('2027-01-01'), undefined); assert.equal(holidayOn('2026-12-31').name, 'Company day');
    const starts = holidays().map((x) => x.start); assert.deepEqual(starts, [...starts].sort());
    box.set('holidays', { id: 'holidays', list: [] }); assert.deepEqual(holidays(), []); box.set('holidays', { id: 'holidays', list: [{ start: 'x' }, null, { id: 'a', name: 'Ok', start: '2027-01-02', end: '2027-01-02' }] }); assert.equal(holidays().length, 1);
  } finally { Object.assign(store, real); }
});
// Thứ Tư 2026-12-30; nghỉ lễ thứ Sáu 1/1.
const NOW = '2026-12-30', OFF = [{ start: '2027-01-01', end: '2027-01-01' }], job = (id, memberId, start, end, status, progress, more) => ({ id, title: id, memberId, start, end, status, progress, ...more });
test('Report: ngày làm việc bỏ cuối tuần và ngày lễ', () => {
  assert.deepEqual(workDays(NOW, 4, OFF), ['2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05']);
  assert.deepEqual(workDays('2027-01-03', 3, OFF, -1), ['2026-12-29', '2026-12-30', '2026-12-31']);
});
test('Report: tiến độ theo ngày đi qua các mốc đã báo cáo', () => {
  const t = job('a', 'm1', '2026-12-21', '2026-12-31', 'doing', 80, { updatedAt: '2026-12-30T03:00:00Z' }), ups = [{ taskId: 'a', date: '2026-12-24', progress: 40 }, { taskId: 'b', date: '2026-12-25', progress: 90 }], pts = track(t, ups, NOW);
  assert.deepEqual(pts, [['2026-12-24', 40], [NOW, 80]]);
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-24', '2026-12-27', NOW, '2027-01-05'].map((d) => progressOn(t, pts, d)), [0, 0, 20, 40, 60, 80, 80]);
  assert.deepEqual(track(job('a', 'm1', NOW, NOW, 'todo', 0), [], NOW), [[NOW, 0]]);
});
test('Report: đường kế hoạch và thực tế tính theo số ngày làm việc', () => {
  // Việc a: 4 ngày làm việc (28 tới 31), tới hôm nay phải xong 3/4. Việc b: 4 ngày làm việc từ thứ Hai 4/1, chưa tới.
  const c = curve([job('a', 'm1', '2026-12-28', '2026-12-31', 'doing', 50), job('b', 'm2', '2027-01-04', '2027-01-07', 'todo', 0)], [], OFF, NOW);
  assert.deepEqual([c.from, c.to, c.plan, c.done], ['2026-12-28', '2027-01-07', 38, 25]);
  const at = Object.fromEntries(c.days.map((x) => [x.d, x])); assert.equal(at['2027-01-01'].plan, 50); assert.equal(at['2027-01-03'].plan, 50); assert.equal(at['2027-01-07'].plan, 100); assert.equal(at['2026-12-31'].done, null);
  assert.equal(curve([], [], OFF, NOW), null); assert.equal(curve([job('x', '', '', '', 'todo', 0)], [], OFF, NOW), null);
  const w = curve([job('w', 'm1', '2026-12-26', '2026-12-27', 'done', 100)], [], OFF, NOW); assert.deepEqual([w.plan, w.done], [100, 100]); // việc chỉ nằm trong cuối tuần
  const long = curve([job('l', 'm1', '2024-01-01', '2028-12-31', 'doing', 10)], [], OFF, NOW); assert.ok(long.days.length < 200 && long.days.some((x) => x.d === NOW));
});
test('Report: khối lượng việc, ngày bận, hạn và báo cáo ngày', () => {
  const people = [{ id: 'm1', name: 'An' }, { id: 'm2', name: 'Binh' }, { id: 'm3', name: 'Chi' }];
  const tasks = [job('a', 'm1', '2026-12-21', '2026-12-24', 'doing', 50), job('b', 'm2', '2026-12-28', '2027-01-04', 'blocked', 10), job('c', 'm2', '2027-01-05', '2027-01-08', 'todo', 0), job('d', 'm3', '2026-12-28', '2026-12-29', 'done', 100, { updatedAt: '2026-12-29T03:00:00Z' }), job('e', 'gone', NOW, NOW, 'todo', 0)];
  const l = load(tasks, people, NOW); assert.deepEqual(l.map((r) => [r.id, r.total, r.late]), [['m2', 2, 0], ['m1', 1, 1], ['m3', 0, 0], ['', 1, 0]]);
  // Việc a trễ, 4 ngày công còn một nửa: chiếm 2 ngày làm việc tính từ hôm nay.
  const b = busy(tasks, people, OFF, NOW, 5); assert.deepEqual(b.days, ['2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05', '2027-01-06']); assert.deepEqual(b.rows.map((r) => r.cells.map((x) => x.length)), [[1, 1, 0, 0, 0], [1, 1, 1, 1, 1], [0, 0, 0, 0, 0]]);
  assert.deepEqual(deadlines(tasks, NOW).map((x) => [x.t.id, x.n]), [['a', -6], ['e', 0], ['b', 5]]);
  const h = habit(tasks, [{ memberId: 'm1', taskId: 'a', date: '2026-12-28', progress: 50 }, { memberId: 'm3', taskId: 'd', date: '2026-12-29', progress: 100 }], people, OFF, NOW, 4);
  assert.deepEqual([h.days, ...h.rows.map((r) => r.cells.map((x) => x.state).join())], [['2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30'], ',yes,no,no', ',no,no,no', ',no,yes,']);
});
