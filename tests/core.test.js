import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShareLink, encodeShareUrl } from '../js/link.js';
import { applyProgress, applyStatus, summarize, equipmentStatus } from '../js/model.js';
import { GraphAdapter } from '../js/adapters/graph.js';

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
test('tỉ lệ lỗi chỉ tính ngày đã nhập thực tế', () => {
  const s = summarize([{ plan: 100, actual: 50, defects: { a: 1 } }, { plan: 100, actual: null, defects: {} }]);
  assert.equal(s.rate, 2); assert.equal(s.reach, 50); assert.equal(s.plan, 200); assert.equal(summarize([]).rate, null);
});
test('trạng thái thiết bị lấy lần gần nhất tới ngày đang xem', () => {
  const logs = [{ equipmentId: 'e', date: '2026-01-01', status: 'run' }, { equipmentId: 'e', date: '2026-01-05', status: 'stop' }];
  assert.equal(equipmentStatus(logs, 'e', '2026-01-04').status, 'run'); assert.equal(equipmentStatus(logs, 'e', '2026-01-05').status, 'stop'); assert.equal(equipmentStatus(logs, 'e', '2025-12-31').date, null);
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
