import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShareLink, encodeShareUrl } from '../js/link.js';
import { applyProgress, applyStatus, askFor, settle, levelOf, PRIORITIES, IMPORTANCE, subCount, fromSubs, tickSub, clash, takeSubs, answerAsk, answerDoc, nextTask, mergeTags } from '../js/model.js';
import { GraphAdapter } from '../js/adapters/graph.js';
import { explain, checkConfig } from '../js/auth.js';
import { access, canUpdate, canTick, isManager, canCreate, hasExtras, hasNew, canRename, hasRepeat, oldDatabase } from '../js/access.js';
import { splitLinks, safeLink, fileKind, plain, weekNo, isWeekend, dates, addDays, bare, callName } from '../js/util.js';
import { vietnam, holidays, holidayOn, missingYear, saveHolidays } from '../js/holidays.js';
import { store } from '../js/store.js';
import { workDays, track, progressOn, curve, load, busy, deadlines, habit, expand } from '../js/stats.js';
import { buildTree, rootsOf, branchOf, above, layout, elbow, findDocs } from '../js/tree.js';
import { sampleData } from '../js/sample.js';
import { splitTags, addTags, tagUse, tagStats, hasTag, spellings, alike } from '../js/tags.js';
import { turns, dueTurn, setRepeat, chains, newRule, repeats, sayRule } from '../js/repeat.js';
import { collect, query, parts, clip, wordsOf, MARKS } from '../js/search.js';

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
test('tên có phần trong ngoặc: chỗ hẹp bỏ ngoặc, chữ đại diện lấy theo tên gọi', () => {
  for (const [name, short, call] of [['An Nguyễn (Nguyễn Văn An)', 'An Nguyễn', 'An'], ['Nguyễn Văn An', 'Nguyễn Văn An', 'An'], ['Bình Lê (QA)', 'Bình Lê', 'Lê'], ['Min Jun（김민준）', 'Min Jun', 'Jun'], ['Lan', 'Lan', 'Lan'], ['Phuong Do (Đỗ Thị Phương)', 'Phuong Do', 'Phuong'],
    ['Hà (QC) Trần', 'Hà Trần', 'Trần'], ['An Nguyễn (Nguyễn Văn', 'An Nguyễn', 'Nguyễn'], ['(An)', '(An)', '(An)'], ['An ()', 'An', 'An'], ['  An   Lê ', 'An Lê', 'Lê']]) assert.deepEqual([bare(name), callName(name)], [short, call], name);
});
test('thẻ: gõ gì cũng được, chỉ khác chữ hoa thì là một, theo cách viết đã có', () => {
  assert.deepEqual(splitTags(' #Line B, safety;Khách hàng\n#a #b '), ['Line B', 'safety', 'Khách hàng', 'a', 'b']);
  assert.deepEqual(addTags(['Line B'], ['line b', '#SAFETY', 'safety', ' ', '#', 'Mới'], ['Safety']), ['Line B', 'Safety', 'Mới']);
  assert.equal(addTags([], Array.from({ length: 15 }, (_, i) => `t${i}`)).length, 10); assert.equal([...addTags([], ['ệ'.repeat(60)])[0]].length, 40);
  const T = [{ id: 'a', status: 'done', progress: 100, end: '2026-01-01', tags: ['Line B', 'Safety'] }, { id: 'b', status: 'doing', progress: 50, end: '2026-01-02', tags: ['line b'] }, { id: 'c', status: 'todo', progress: 0, end: '2026-02-01', tags: ['Line B', '', 5] }, { id: 'd', status: 'todo', tags: 'x' }];
  assert.deepEqual(tagUse(T).map((x) => [x.name, x.n]), [['Line B', 3], ['Safety', 1]]); assert.deepEqual(tagUse(T, (t) => t.id === 'b').map((x) => x.n), [1, 0]); assert.ok(hasTag(T[1], '#LINE B') && !hasTag(T[3], 'x'));
  const [s] = tagStats(T, '2026-01-10'); assert.deepEqual([s.total, s.done, s.doing, s.blocked, s.todo, s.late, s.pct], [3, 1, 1, 0, 1, 1, 50]);
});
test('tìm nhanh theo thẻ: gõ tên thẻ, gõ #thẻ, hoặc bấm thẻ', () => {
  const day = '2026-01-05', items = collect({ day, tasks: [{ id: 'a', title: 'Order nozzles', status: 'todo', end: '2026-01-09', tags: ['Line B', 'Safety'] }, { id: 'b', title: 'Safety training', status: 'todo', end: '2026-01-08', tags: ['Training'] }, { id: 'c', title: 'Move cabinet', status: 'done', end: '2026-01-02', tags: ['Line B'] }] });
  const ids = (q) => query(items, { day, ...q }).rows.map((x) => x.id);
  assert.deepEqual(ids({ text: 'safety' }), ['b', 'a']); assert.deepEqual(ids({ text: '#safety' }), ['a']); assert.deepEqual(ids({ text: '#line b' }), ['a', 'c']); assert.deepEqual(ids({ text: '#line cabinet' }), ['c']); assert.deepEqual(ids({ text: '#safty' }), ['a']);
  const r = query(items, { day, tags: ['line b'] }); assert.deepEqual(r.rows.map((x) => x.id), ['a', 'c']); assert.deepEqual(r.tags, { 'line b': 2, safety: 1 }); assert.deepEqual(ids({ tags: ['line b', 'safety'] }), ['a']); assert.equal(r.marks.done, 1);
});
test('gộp thẻ: tìm đủ cách viết, không để trùng, bỏ thẻ được', () => {
  const tasks = [{ tags: ['Line A', 'Safety'] }, { tags: ['line a'] }, { tags: ['Line-A', 'line a', 'Audit'] }, { tags: ['Line B', 'Lines B'] }, {}];
  assert.deepEqual(spellings(tasks, ['LINE A']), ['Line A', 'line a']); assert.deepEqual(alike(tagUse(tasks)).map((l) => l.map((x) => x.key).sort()), [['line a', 'line-a']], 'Line A và Line B khác nhau');
  assert.deepEqual(alike(tagUse([{ tags: ['Audit'] }, { tags: ['audits'] }, { tags: ['Khách hàng'] }, { tags: ['Khach hang'] }])).length, 2);
  assert.deepEqual(mergeTags(tasks[2], ['Line-A', 'line a'], 'Line A').tags, ['Line A', 'Audit']); assert.deepEqual(mergeTags(tasks[0], ['Safety'], '').tags, ['Line A']);
});
const REP = (repeat, start = '2026-01-05', end = start, o = {}) => ({ id: 'a', series: 'a', title: 'Check', start, end, status: 'todo', progress: 0, repeat: { len: 0, work: true, day: start, ...repeat }, ...o });
const HOL = [{ id: 'h', name: 'Holiday', start: '2026-01-12', end: '2026-01-13' }], next = (t, n = 4) => turns(t, HOL, { n }).map((x) => x.start === x.end ? x.start : `${x.start}>${x.end}`);
test('lặp lại: hàng ngày, hàng tuần, hàng tháng; tránh ngày nghỉ', () => {
  assert.deepEqual(next(REP({ every: 'day' }, '2026-01-08')), ['2026-01-09', '2026-01-14', '2026-01-15', '2026-01-16']); assert.deepEqual(next(REP({ every: 'day', work: false }, '2026-01-08'), 3), ['2026-01-09', '2026-01-10', '2026-01-11']);
  assert.deepEqual(next(REP({ every: 'week', on: [1, 5] })), ['2026-01-09', '2026-01-14', '2026-01-16', '2026-01-19'], 'thứ Hai là ngày lễ thì dời sang ngày làm việc kế tiếp'); assert.deepEqual(next(REP({ every: 'week', on: [6] }), 2), ['2026-01-10', '2026-01-17'], 'tự chọn thứ Bảy thì giữ thứ Bảy');
  assert.deepEqual(next(REP({ every: 'month', on: 31, work: false }, '2026-01-31'), 3), ['2026-02-28', '2026-03-31', '2026-04-30']); assert.deepEqual(next(REP({ every: 'month', on: 31 }, '2026-01-30'), 2), ['2026-02-02', '2026-03-02'], 'ngày 31/1 và 28/2 là thứ Bảy: dời sang thứ Hai');
  assert.deepEqual(next(REP({ every: 'week', on: [4], len: 1 }, '2026-01-01', '2026-01-02'), 2), ['2026-01-08>2026-01-09', '2026-01-15>2026-01-16']); assert.deepEqual(next(REP({ every: 'week', on: [5], len: 1 }, '2026-01-02', '2026-01-05'), 1), ['2026-01-09>2026-01-14'], 'hạn rơi vào ngày nghỉ thì dời');
});
test('lặp lại: tới ngày mới tạo, lỡ nhiều ngày chỉ tạo lần gần nhất, dừng rồi chạy tiếp', () => {
  const t = REP({ every: 'day' }); assert.equal(dueTurn(t, '2026-01-05', []), null); assert.equal(dueTurn(t, '2026-01-06', []).start, '2026-01-06'); assert.equal(dueTurn(t, '2026-01-10', []).start, '2026-01-09', 'thứ Bảy: lần của thứ Sáu'); assert.equal(dueTurn({ ...t, repeat: undefined }, '2026-02-01', []), null);
  const n = nextTask({ ...t, blocker: 'x', progress: 50, status: 'doing', asks: { due: {} }, memberId: 'gone', subs: [{ id: 's', title: 'S', done: true, doneBy: 'm', doneAt: 'x', memberId: 'm1', end: '2026-01-05' }] }, dueTurn(t, '2026-01-07', []), (id) => id === 'm1');
  assert.deepEqual([n.id, n.series, n.start, n.end, n.status, n.progress, n.memberId, n.repeat.day, 'asks' in n, 'blocker' in n], ['a-20260107', 'a', '2026-01-07', '2026-01-07', 'todo', 0, '', '2026-01-07', false, false]); assert.deepEqual(n.subs, [{ id: 's', title: 'S', done: false, memberId: 'm1', end: '2026-01-07' }]);
  const rule = newRule('week', '2026-01-07', '2026-01-09'); assert.deepEqual(rule, { every: 'week', on: [3], len: 2, work: true }); assert.equal(sayRule(rule), 'Every week on Wed'); assert.equal(sayRule({ every: 'month', on: 22 }), 'Every month on the 22nd');
  const plain = { id: 'z', title: 'Z', start: '2026-01-07', end: '2026-01-09' }, on = setRepeat(plain, rule, '2026-01-20'); assert.deepEqual([on.series, on.repeat.day, repeats(on), repeats(plain)], ['z', '2026-01-20', true, false]); assert.equal(turns(on, [], { n: 1 })[0].start, '2026-01-21', 'không tạo cho ngày đã qua');
  assert.equal(setRepeat(on, { ...rule }, '2026-03-01').repeat.day, '2026-01-20', 'lưu lại mà không đổi luật thì giữ nhịp cũ'); assert.equal(setRepeat(on, { ...rule, on: [1] }, '2026-03-01').repeat.day, '2026-03-01');
  const off = setRepeat(on, null, '2026-02-01'); assert.deepEqual([off.series, off.repeat], ['z', undefined]); assert.equal(setRepeat(off, rule, '2026-04-01').series, 'z', 'bật lại thì vẫn chung một chuỗi');
  const c = chains([{ ...t, repeat: undefined }, n, plain]); assert.deepEqual([...c.keys()], ['a']); assert.deepEqual([c.get('a').list.map((x) => x.id), c.get('a').head.id], [['a-20260107', 'a'], 'a-20260107']);
});
test('tìm nhanh: việc lặp lại chỉ giữ lần đã xong gần nhất', () => {
  const items = collect({ day: '2026-01-09', tasks: [REP({}, '2026-01-05', '2026-01-05', { id: 'a', status: 'done', progress: 100, repeat: undefined }), REP({}, '2026-01-06', '2026-01-06', { id: 'b', status: 'done', progress: 100, repeat: undefined }), REP({ every: 'day' }, '2026-01-07', '2026-01-07', { id: 'c' })] });
  assert.deepEqual(query(items, { text: 'check', day: '2026-01-09' }).rows.map((x) => x.id), ['c', 'b']);
});
test('cơ sở dữ liệu bản cũ: member chưa tạo được việc, admin được nhắc', () => {
  Object.assign(access, { role: 'member', memberId: 'm1', email: 'a@b.c' }); assert.equal(canCreate(), false); access.schema = 2; assert.deepEqual([canCreate(), hasExtras()], [true, false]); access.schema = 3; assert.deepEqual([hasExtras(), hasNew()], [true, false]); access.schema = 4; assert.deepEqual([hasNew(), canRename()], [true, false]); access.schema = 5; assert.deepEqual([canRename(), hasRepeat()], [true, false]); access.schema = 6; assert.equal(hasRepeat(), true);
  access.role = 'admin'; assert.equal(oldDatabase(), false); access.schema = 5; assert.deepEqual([oldDatabase(), hasRepeat()], [true, false]); access.schema = 4; assert.deepEqual([oldDatabase(), canRename()], [true, true]); access.schema = 3; assert.equal(oldDatabase(), true); delete access.schema; assert.equal(oldDatabase(), true); assert.equal(canCreate(), true); Object.assign(access, { memberId: '', email: '' }); assert.deepEqual([oldDatabase(), hasNew(), hasRepeat()], [false, true, true]);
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
const sub = (id, done, more) => ({ id, title: id, memberId: '', end: '', done, ...more });
test('việc nhỏ: % là tỉ lệ đã xong, trạng thái đi theo', () => {
  const t = { status: 'todo', progress: 0, subs: [sub('a', false), sub('b', false), sub('c', false)] };
  assert.deepEqual(subCount(t), [0, 3]); assert.deepEqual(subCount({}), [0, 0]); assert.equal(fromSubs({ status: 'doing', progress: 40 }).progress, 40);
  const one = tickSub(t, 'a', true, 'me', 'now'); assert.deepEqual([one.progress, one.status, one.subs[0].doneBy, one.subs[0].doneAt], [33, 'doing', 'me', 'now']);
  const all = ['b', 'c'].reduce((x, id) => tickSub(x, id, true, 'me', 'now'), { ...one, status: 'blocked', blocker: 'x' }); assert.deepEqual([all.progress, all.status, all.blocker], [100, 'done', '']);
  const back = tickSub(all, 'c', false, 'me', 'now'); assert.deepEqual([back.progress, back.status, 'doneBy' in back.subs[2]], [67, 'doing', false]);
  assert.deepEqual(['todo', 'doing', 'blocked', 'done'].map((s) => clash(t, s)), [false, false, false, true]); assert.deepEqual(['todo', 'doing', 'blocked', 'done'].map((s) => clash(all, s)), [true, true, true, false]); assert.deepEqual(['todo', 'doing'].map((s) => clash(one, s)), [true, false]); assert.equal(clash({ status: 'done' }, 'todo'), false);
});
test('việc nhỏ: member giao người khác thì thành yêu cầu, người quản lý giao ngay', () => {
  const t = { asks: { dates: { by: 'me' }, sub_b: { by: 'me', at: 'old', to: 'x' }, sub_c: { by: 'me', at: 'old', to: 'x' } }, subs: [sub('a', false), sub('b', false), sub('c', true, { doneBy: 'x', doneAt: 'then' })] };
  const list = [{ ...t.subs[0], memberId: 'ha' }, { ...t.subs[1], to: 'x', done: true }, sub('new', true)];
  const m = takeSubs(t, list, 'me', 'now', false); assert.deepEqual(m.asks, { dates: { by: 'me' }, sub_b: { by: 'me', at: 'old', to: 'x' }, sub_a: { by: 'me', at: 'now', to: 'ha' } }); // yêu cầu cũ còn, việc c đã bỏ nên yêu cầu của nó mất
  assert.deepEqual(m.subs.map((s) => [s.id, s.memberId, s.done, s.doneBy]), [['a', '', false, undefined], ['b', '', true, 'me'], ['new', '', true, 'me']]); assert.equal('to' in m.subs[1], false);
  const d = takeSubs(t, [{ ...t.subs[0], memberId: 'ha' }, { ...t.subs[1], memberId: 'lan' }, t.subs[2]], 'sup', 'now', true); assert.deepEqual([d.subs.map((s) => s.memberId), Object.keys(d.asks), d.subs[2].doneBy], [['ha', 'lan', ''], ['dates'], 'x']);
  assert.deepEqual(answerAsk({ subs: [sub('a', false)], asks: { sub_a: { by: 'me', to: 'ha' } } }, 'sub_a', true, 'sup', 'now'), { subs: [sub('a', false, { memberId: 'ha' })], asks: {}, answer: { kind: 'sub_a', ok: true, by: 'sup', to: 'me', at: 'now' } });
  assert.equal(answerAsk({ asks: { remove: { by: 'me' } } }, 'remove', true), null); assert.equal(answerAsk({ start: 'a', asks: { dates: { by: 'me', start: 'b', end: 'c' } } }, 'dates', false, 's', 'n').start, 'a');
  Object.assign(access, { role: 'member', memberId: 'ha' }); assert.deepEqual([canTick({ memberId: 'me' }, { memberId: 'ha' }), canTick({ memberId: 'me' }, { memberId: '' }), canTick({ memberId: 'ha' }, { memberId: '' })], [true, false, true]); Object.assign(access, { role: 'admin', memberId: '' });
});
test('việc nhỏ giao cho người khác tính vào khối lượng của người đó', () => {
  const people = [{ id: 'm1', name: 'An' }, { id: 'm2', name: 'Binh' }], list = [job('a', 'm1', '2026-12-28', '2027-01-08', 'doing', 33, { subs: [sub('1', true, { memberId: 'm2' }), sub('2', false, { memberId: 'm2', end: '2026-12-31' }), sub('3', false)] }), job('b', 'm1', '2026-12-28', '2026-12-29', 'done', 100, { subs: [sub('1', false, { memberId: 'm2' })] })], x = expand(list);
  assert.deepEqual(x.map((t) => [t.id, t.memberId, t.end, t.status]), [['a', 'm1', '2027-01-08', 'doing'], ['a.1', 'm2', '2027-01-08', 'done'], ['a.2', 'm2', '2026-12-31', 'doing'], ['b', 'm1', '2026-12-29', 'done'], ['b.1', 'm2', '2026-12-29', 'done']]);
  assert.deepEqual(load(x, people, NOW).map((r) => [r.id, r.total, r.subs]), [['m1', 1, 0], ['m2', 1, 1]]); assert.deepEqual(busy(x, people, OFF, NOW, 3).rows[1].cells.map((c) => c.length), [1, 1, 0]); assert.deepEqual(deadlines(x, NOW).map((d) => d.t.ref), ['a']);
});
const node = (id, parent, name, more) => ({ id, parent, name, links: [], ...more });
test('Library: dựng cây, xếp tên theo số, giữ màu nhánh gốc', () => {
  const rows = [node('b', '', 'Quality'), node('a', '', 'Équipment'), node('a10', 'a', 'Step 10'), node('a2', 'a', 'step 2'), node('a2x', 'a2', 'Leaf'), node('lost', 'gone', 'Orphan'), node('p', 'a', 'Pending', { ask: { kind: 'add', by: 'ha' } })];
  const t = buildTree(rows, (r) => r.ask?.kind !== 'add'); assert.deepEqual([...t.keys()], ['a', 'a2', 'a2x', 'a10', 'lost', 'b']); assert.deepEqual(rootsOf(t).map((n) => n.tone), ['blue', 'peach', 'mint']);
  assert.deepEqual([t.get('a').size, t.get('a').kids, t.get('a2x').path, t.get('a2x').depth, t.get('a2x').tone], [3, ['a2', 'a10'], ['Équipment', 'step 2'], 3, 'blue']); assert.deepEqual(above(t, 'a2x'), ['a', 'a2']); assert.deepEqual(branchOf(t, 'a').map((n) => n.id), ['a', 'a2', 'a2x', 'a10']); assert.equal(buildTree(rows).has('p'), true);
  const loop = buildTree([node('x', 'y', 'X'), node('y', 'x', 'Y'), node('z', '', 'Z')]); assert.deepEqual([...loop.keys()].sort(), ['x', 'y', 'z']); assert.equal(rootsOf(loop).length, 2); // vòng lặp không làm treo app và không mất nhánh nào
  assert.equal(buildTree([]).size, 0);
});
test('Library: ô cha nằm giữa các ô con, nhánh thu gọn chỉ chiếm một hàng', () => {
  const t = buildTree([node('a', '', 'A'), node('a1', 'a', '1'), node('a2', 'a', '2'), node('b', '', 'B')]), size = { wide: (depth) => (depth === 1 ? 200 : 240), h: 50, gx: 40, gy: 10, root: 100 }; // mỗi tầng rộng một kiểu
  const l = layout(t, new Set(), size); assert.deepEqual([...l.spots].map(([k, p]) => [k, p.x, p.y, p.w]), [['a1', 380, 0, 240], ['a2', 380, 60, 240], ['a', 140, 30, 200], ['b', 140, 130, 200]]); assert.deepEqual([l.width, l.height, l.root], [620, 180, { x: 0, y: 80 }]);
  const s = layout(t, new Set(['a']), size); assert.deepEqual([...s.spots.keys()], ['a', 'b']); assert.deepEqual([s.width, s.height], [340, 120]); assert.deepEqual(layout(buildTree([]), new Set(), size).height, 50);
  const shape = (d) => d.replace(/-?[\d.]+/g, '0'); assert.equal(shape(elbow(0, 0, 40, 0)), shape(elbow(0, 100, 40, 3))); assert.match(elbow(0, 0, 40, 60), /^M0 0H10Q20 0 20 10V50Q20 60 30 60H40$/);
});
test('Library: tìm nhanh không phân biệt dấu, theo tên, tên file và đường dẫn', () => {
  const t = buildTree([node('a', '', 'Máy ép nhiệt'), node('a1', 'a', 'Hướng dẫn', { links: ['https://a.b/press-manual.pdf'], note: 'Bản 2' }), node('a2', 'a', 'Cài đặt', { links: ['https://a.b/x.xlsx'] }), node('b', '', 'Ép thử')]), ids = (q) => findDocs(q, t).map((n) => n.id);
  assert.deepEqual(ids('ep'), ['b', 'a', 'a2', 'a1']); assert.deepEqual(ids('huong dan'), ['a1']); assert.deepEqual(ids('may cai dat'), ['a2']); assert.deepEqual(ids('manual'), ['a1']); assert.deepEqual(ids('excel'), ['a2']); assert.deepEqual(ids('ban 2'), ['a1']); assert.deepEqual([ids(''), ids('  '), ids('khong co')], [[], [], []]);
});
test('Library: trả lời đề xuất', () => {
  const d = { id: 'a', parent: 'r', name: 'Old', note: 'n' }, by = { by: 'ha', at: 'x' };
  assert.deepEqual(answerDoc({ ...d, ask: { kind: 'edit', ...by, set: { name: 'New' } } }, true, 'sup', 'now'), { ...d, name: 'New', updatedBy: 'ha', updatedAt: 'now', approvedBy: 'sup' }); assert.deepEqual(answerDoc({ ...d, ask: { kind: 'edit', ...by, set: { name: 'New' } } }, false), d);
  assert.equal(answerDoc({ ...d, ask: { kind: 'add', ...by } }, false), null); assert.equal(answerDoc({ ...d, ask: { kind: 'remove', ...by } }, true), null); assert.deepEqual(answerDoc({ ...d, ask: { kind: 'remove', ...by } }, false), d); assert.equal('ask' in answerDoc({ ...d, ask: { kind: 'add', ...by } }, true, 's', 'n'), false);
});
/* Tìm nhanh */
const people = { a: { id: 'a', name: 'Trần Thị Lan' }, b: { id: 'b', name: 'Nguyễn Hà' } }, D = '2026-03-10';
const work = (id, title, more) => ({ id, title, memberId: 'a', status: 'doing', progress: 40, start: '2026-03-01', end: '2026-03-20', priority: 'normal', important: 'low', ...more });
const pile = (tasks, more) => collect({ tasks, person: (id) => people[id], day: D, ...more });
const ids = (items, text, more) => query(items, { text, day: D, ...more }).rows.map((x) => x.id);
test('tìm nhanh: không phân biệt dấu, thứ tự từ, và trộn được tên việc, người, trạng thái', () => {
  const items = pile([work('t1', 'Lắp máy gắn linh kiện 2'), work('t2', 'Đo độ dày lớp mạ', { memberId: 'b', status: 'blocked', blocker: 'Chờ mẫu' }), work('t3', 'Kiểm tra máy in')]);
  assert.deepEqual(ids(items, 'linh kien lap'), ['t1']); assert.deepEqual(ids(items, 'do day'), ['t2']); assert.deepEqual(ids(items, 'ĐO'), ['t2']);
  assert.deepEqual(ids(items, 'ha blocked'), ['t2']); assert.deepEqual(ids(items, 'lan may').sort(), ['t1', 't3']); assert.deepEqual(ids(items, 'lan blocked'), []);
  assert.deepEqual(ids(items, 'cho mau'), ['t2'], 'tìm được theo lý do Blocked');
});
test('tìm nhanh: khớp ở tên đứng trước, việc đã xong đứng sau, gõ 1-2 chữ chỉ tính đầu từ', () => {
  const items = pile([work('done', 'Audit report', { status: 'done' }), work('note', 'Line check', { note: 'See the audit file' }), work('late', 'Audit line', { end: '2026-03-05' }), work('next', 'Audit tools', { end: '2026-03-15' })]);
  assert.deepEqual(ids(items, 'audit'), ['late', 'next', 'done', 'note']); assert.deepEqual(ids(items, 'ch'), ['note']); assert.deepEqual(ids(items, 'it'), [], 'không khớp giữa từ Audit');
  assert.deepEqual(query(items, { text: 'audit file', day: D }).rows[0].why.slice(0, 2), ['Note', 'See the audit file']);
});
test('tìm nhanh: báo cáo ngày, tên file, việc nhỏ và tài liệu', () => {
  const t = work('t1', 'Install mounter', { links: ['https://x.com/speed%20test.xlsx'], subs: [{ id: 's1', title: 'Order belts', memberId: 'b', end: '2026-03-12', done: false }, { id: 's2', title: 'Align', memberId: '', end: '', done: true }] });
  const docs = [...buildTree([{ id: 'd1', parent: '', name: 'Equipment', links: [] }, { id: 'd2', parent: 'd1', name: 'Belt manual', links: ['https://x.com/m.pdf'], note: '' }]).values()];
  const items = pile([t], { docs, updates: [{ taskId: 't1', date: '2026-03-09', done: 'Conveyor aligned', issue: 'Missing screws' }] });
  assert.deepEqual(ids(items, 'conveyor'), ['t1']); assert.equal(query(items, { text: 'screws', day: D }).rows[0].why[0], '9 Mar, issue'); assert.deepEqual(ids(items, 'speed test'), ['t1']);
  assert.deepEqual(ids(items, 'belt'), ['s1', 'd2'], 'việc đứng trước tài liệu'); assert.deepEqual(ids(items, 'pdf'), ['d2']); assert.deepEqual(ids(items, 'mounter'), ['t1'], 'không kéo theo việc nhỏ bên trong');
  assert.deepEqual(ids(items, 'ha'), ['s1'], 'việc nhỏ giao cho Hà'); assert.deepEqual(ids(items, 'equipment'), ['d1']);
});
test('tìm nhanh: bộ lọc bấm sẵn đếm đúng số dòng sẽ còn lại', () => {
  const items = pile([work('late', 'A', { end: '2026-03-05', priority: 'high' }), work('soon', 'B', { end: '2026-03-15', subs: [{ id: 's1', title: 'C', memberId: 'b', end: '', done: false }, { id: 's2', title: 'D', memberId: '', end: '', done: false }] }), work('far', 'E', { end: '2026-04-15', memberId: '' }), work('done', 'F', { status: 'done', end: '2026-03-02' })]);
  const all = query(items, { day: D }); assert.deepEqual(all.marks, { late: 1, blocked: 0, soon: 2, high: 1, star: 0, done: 1 }); assert.deepEqual(Object.keys(all.marks), MARKS.map(([k]) => k));
  assert.deepEqual(ids(items, '', { marks: ['soon'] }), ['soon', 's1'], 'có việc nhỏ giao cho người khác, không có việc nhỏ của chính người phụ trách'); assert.deepEqual(ids(items, '', { who: 'b' }), ['s1']); assert.deepEqual(ids(items, '', { who: '' }), ['far']);
  assert.equal(query(items, { marks: ['late'], day: D }).marks.high, 1); assert.deepEqual(ids(items, '', { marks: ['late', 'done'] }), []);
});
test('tìm nhanh: gõ nhầm vẫn ra tên gần giống, tên khác hẳn thì không', () => {
  const items = pile([work('t1', 'Install component mounter 2'), work('t2', 'Calibrate camera')]);
  for (const x of ['mouter', 'monuter', 'mounterr']) { const r = query(items, { text: x, day: D }); assert.equal(r.guess, true, x); assert.deepEqual(r.rows.map((y) => y.id), ['t1'], x); }
  assert.deepEqual(ids(items, 'zzzz'), []); assert.equal(query(items, { text: 'mount', day: D }).guess, false);
});
test('tìm nhanh: tô đúng chữ khớp, cắt đoạn văn dài quanh chữ đó', () => {
  const on = (raw, text) => parts(raw, wordsOf(text)).filter(([, x]) => x).map(([t]) => t);
  assert.deepEqual(on('Đo độ dày'.normalize('NFD'), 'do day'), ['Đo', 'dày'], 'mỗi từ chỉ tô chỗ khớp đầu tiên'); assert.deepEqual(on('Lắp máy', 'may'), ['máy']); assert.deepEqual(on('장비 점검', '점검'), ['점검']); assert.deepEqual(on('<b>Bold</b>', 'bold'), ['Bold']);
  assert.equal(parts('Lắp <máy>', ['may']).map(([t]) => t).join(''), 'Lắp <máy>');
  const cut = clip(`${'word '.repeat(60)}target ${'tail '.repeat(60)}`, ['target']); assert.ok(cut.length < 125 && cut.includes('target') && cut.startsWith('…') && cut.endsWith('…'));
});
test('dữ liệu mẫu: % khớp với việc nhỏ, thông báo và nhánh đều có thật', () => {
  const s = sampleData(), ids = new Set([...s.tasks, ...s.library].map((x) => x.id));
  for (const t of s.tasks) if (t.subs) assert.deepEqual([fromSubs(t).progress, fromSubs(t).status], [t.progress, t.status], t.id);
  assert.ok(s.notices.every((n) => ids.has(n.ref))); assert.equal(buildTree(s.library).size, s.library.length); assert.ok(s.library.every((x) => !x.parent || ids.has(x.parent)));
});
