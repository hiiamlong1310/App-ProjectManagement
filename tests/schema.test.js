// Kiểm tra quyền trong supabase/schema.sql bằng Postgres thật chạy trong Node.
// Cần: npm i --no-save @electric-sql/pglite. Chưa cài thì bỏ qua.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { PGlite } = await import(process.env.PGLITE ?? '@electric-sql/pglite').catch(() => ({}));
const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const U = { admin: '00000000-0000-4000-8000-000000000001', sup: '00000000-0000-4000-8000-000000000002', new1: '00000000-0000-4000-8000-000000000004', new2: '00000000-0000-4000-8000-000000000005', mem: '00000000-0000-4000-8000-000000000003', out: '00000000-0000-4000-8000-000000000009' };

// Dựng phần Supabase có sẵn. "owner" đóng vai tài khoản postgres của Supabase: không phải superuser.
export async function setup(db) {
  await db.exec(`create role anon; create role authenticated; create role service_role; create role supabase_auth_admin; create role owner createrole;
    create schema auth authorization supabase_auth_admin;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, last_sign_in_at timestamptz, email_confirmed_at timestamptz, raw_user_meta_data jsonb); create table auth.sessions (id uuid primary key, user_id uuid references auth.users on delete cascade);
    alter table auth.users owner to supabase_auth_admin; alter table auth.sessions owner to supabase_auth_admin;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated, owner; grant all on auth.users, auth.sessions to owner;
    alter schema public owner to owner; grant usage on schema public to anon, authenticated; grant create on database ${(await db.query('select current_database() d')).rows[0].d} to owner;
    alter default privileges for role owner in schema public grant all on tables to anon, authenticated; alter default privileges for role owner in schema public grant all on functions to anon, authenticated; alter default privileges for role owner in schema public grant all on sequences to anon, authenticated;`);
  await db.exec(`set role owner; ${process.env.OLD_SCHEMA ? readFileSync(process.env.OLD_SCHEMA, 'utf8') : ''}; ${sql}; ${sql}; reset role;`); // chạy hai lần: phải chạy lại được
}

test('schema: quyền Admin, Supervisor, Member', { skip: !PGlite && 'chưa cài pglite' }, async (t) => {
  const db = await PGlite.create();
  await setup(db);
  const as = async (who, q, args = [], session = who && U[who]) => {
    await db.exec(who ? `set role authenticated; select set_config('request.jwt.claims', '${JSON.stringify({ sub: U[who], session_id: session })}', false);` : `set role anon; select set_config('request.jwt.claims', '', false);`);
    try { return (await db.query(q, args)).rows; } finally { await db.exec('reset role'); }
  };
  const save = async (who, coll, data, version = null, force = false) => Number((await as(who, 'select public.save_record($1,$2,$3,$4,$5) v', [coll, data.id, data, version, force]))[0].v);
  const denied = (p, re = /access level|no access|Only an admin|permission denied/) => assert.rejects(p, re);
  const register = async (who, email, name) => { await db.exec('set role supabase_auth_admin'); try { await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [U[who], email, name ? { name } : {}]); } finally { await db.exec('reset role'); } };
  const confirm = async (who) => { await db.exec('set role supabase_auth_admin'); try { await db.query('update auth.users set email_confirmed_at = now() where id = $1', [U[who]]); await db.query('insert into auth.sessions values ($1, $1)', [U[who]]); } finally { await db.exec('reset role'); } };

  await db.exec(`set role owner; select private.put_account('Admin@X.com ', 'An', 'Lead', 'admin'); reset role;`);
  const join = async (who, email) => { await register(who, email); await confirm(who); };
  await join('admin', 'admin@x.com');
  const [{ a }] = await as('admin', 'select public.my_account() a');
  assert.equal(a.role, 'admin'); assert.equal(a.email, 'admin@x.com'); assert.equal(a.schema, 3);

  await as('admin', `select public.save_account('sup@x.com','Binh','Production','supervisor',true)`);
  await as('admin', `select public.save_account('mem@x.com','Chi','Quality','member',true)`);
  await join('sup', 'sup@x.com'); await join('mem', 'mem@x.com');
  const mem = (await as('mem', 'select public.my_account() a'))[0].a.memberId, sup = (await as('sup', 'select public.my_account() a'))[0].a.memberId;
  const task = { id: 't1', title: 'A', memberId: mem, start: '2026-01-01', end: '2026-01-05', status: 'todo', progress: 0 };
  let v = await save('sup', 'tasks', task); await save('sup', 'tasks', { ...task, id: 't2', memberId: sup });

  await t.test('member: tự sửa tên, ưu tiên, tiến độ việc của mình; ngày và người phụ trách thì không', async () => {
    v = await save('mem', 'tasks', { ...task, progress: 50, status: 'doing', links: ['https://a.b/c'] }, v);
    v = await save('mem', 'tasks', { ...task, title: 'B', priority: 'high', important: 'high', blocker: 'No parts', note: 'n' }, v);
    for (const x of [{ title: ' ' }, { title: 'x'.repeat(201) }, { priority: 'boss' }, { important: 'max' }, { blocker: 'x'.repeat(301) }, { start: '2025-12-01' }, { answer: { ok: true } }]) await denied(save('mem', 'tasks', { ...task, ...x }, v));
    await denied(save('mem', 'tasks', { ...task, end: '2027-01-01' }, v)); await denied(save('mem', 'tasks', { ...task, memberId: sup }, v, true));
    await denied(save('mem', 'tasks', { ...task, id: 't2', memberId: sup, progress: 9 }, null, true));
    const [r] = await as('mem', `select data from public.records where id = 't1'`); assert.equal(r.data.updatedBy, mem);
  });
  const get = async (id) => (await as('admin', 'select data, version::int, deleted from public.records where id = $1', [id]))[0];
  const decide = (who, id, kind, ok, at) => as(who, 'select public.decide_request($1,$2,$3,$4) v', [id, kind, ok, at]);
  await t.test('member: tạo việc mới đứng tên mình', async () => {
    const n = { ...task, id: 'n1', title: 'New' };
    await save('mem', 'tasks', n); assert.equal((await get('n1')).data.memberId, mem);
    for (const [i, x] of [{ memberId: sup }, { memberId: '' }, { title: '' }, { end: '2025-01-01' }, { end: 'soon' }, { status: 'x' }, { answer: {} }, { asks: [] }].entries()) await denied(save('mem', 'tasks', { ...n, id: `bad${i}`, ...x }));
    await save('sup', 'tasks', { ...task, id: 'gone' }); await as('sup', `select public.remove_record('tasks','gone',null,true)`); await denied(save('mem', 'tasks', { ...n, id: 'gone' })); // không ghi đè bản đã xóa
  });
  await t.test('xin duyệt: đổi ngày, xóa, giao cho người khác', async () => {
    const ask = async (id, kind, x, at = 'a1') => { const c = await get(id); return save('mem', 'tasks', { ...c.data, asks: { ...c.data.asks, [kind]: { by: mem, at, ...x } } }, c.version); };
    // yêu cầu giả hoặc sai dạng
    for (const [k, x] of [['dates', { by: sup, start: '2026-01-01', end: '2026-01-09' }], ['dates', { start: '2026-01-09', end: '2026-01-01' }], ['dates', {}], ['assign', { to: 'nobody' }], ['assign', { to: mem }], ['assign', {}], ['other', {}]]) await denied(ask('n1', k, x));
    const old = await get('n1'); await denied(save('mem', 'tasks', { ...old.data, end: '2026-01-09', asks: { dates: { by: mem, at: 'a', start: '2026-01-01', end: '2026-01-09' } } }, old.version)); // gửi yêu cầu nhưng tự đổi luôn
    // đổi ngày
    await ask('n1', 'dates', { start: '2026-01-02', end: '2026-01-09' }); assert.equal((await get('n1')).data.end, '2026-01-05');
    await denied(decide('mem', 'n1', 'dates', true, 'a1')); await assert.rejects(decide('sup', 'n1', 'dates', true, 'older'), /changed, answered or withdrawn/); await denied(decide(null, 'n1', 'dates', true, 'a1'));
    await decide('sup', 'n1', 'dates', true, 'a1'); let r = await get('n1'); assert.deepEqual([r.data.start, r.data.end, r.data.asks, r.data.answer.ok, r.data.answer.to], ['2026-01-02', '2026-01-09', {}, true, mem]);
    await assert.rejects(decide('sup', 'n1', 'dates', true, 'a1'), /answered/);
    await ask('n1', 'dates', { start: '2026-01-02', end: '2026-02-09' }, 'a2'); await decide('admin', 'n1', 'dates', false, 'a2'); r = await get('n1'); assert.deepEqual([r.data.end, r.data.answer.ok], ['2026-01-09', false]);
    // giao cho người khác: chính người đó nhận, member khác thì không
    await ask('t1', 'assign', { to: sup }); await denied(decide('mem', 't1', 'assign', true, 'a1')); assert.equal((await get('t1')).data.memberId, mem);
    r = await get('t1'); await save('mem', 'tasks', { ...r.data, asks: {} }, r.version); assert.deepEqual((await get('t1')).data.asks, {}); // tự rút
    await as('admin', `select public.save_account('sup@x.com','Binh','Production','member',true)`); await ask('n1', 'assign', { to: sup }, 'a3'); await decide('sup', 'n1', 'assign', true, 'a3'); assert.equal((await get('n1')).data.memberId, sup); // lúc này sup chỉ là member
    await denied(ask('n1', 'remove', {})); await denied(decide('sup', 't1', 'dates', true, 'a1'), /answered|access level/); await as('admin', `select public.save_account('sup@x.com','Binh','Production','supervisor',true)`);
    // xóa
    await save('mem', 'tasks', { ...task, id: 'n2' }); await ask('n2', 'remove', {}); assert.equal((await get('n2')).deleted, false); await decide('sup', 'n2', 'remove', true, 'a1'); assert.equal((await get('n2')).deleted, true);
    v = (await get('t1')).version;
  });
  await t.test('member: chỉ báo cáo ngày của mình', async () => {
    const u = { id: 'u1', taskId: 't1', memberId: mem, done: 'x' };
    await save('mem', 'updates', u); await denied(save('mem', 'updates', { ...u, id: 'u2', memberId: sup })); await denied(save('mem', 'updates', { ...u, id: 'u3', taskId: 't2' })); await denied(save('mem', 'updates', { id: 'u4', taskId: 't1' }));
    await save('sup', 'updates', { id: 'u5', taskId: 't2', memberId: sup, done: 'y' }); await denied(save('mem', 'updates', { ...u, id: 'u5' }, null, true));
    for (const c of ['settings', 'members', 'tasks', 'lines', 'daily']) await denied(save('mem', c, { id: 'z' }));
    await denied(as('mem', `select public.remove_record('tasks','t1',null,true)`));
  });
  await t.test('ngày lễ: Supervisor và Admin sửa, Member chỉ xem', async () => {
    const h = { id: 'holidays', list: [{ id: 'h1', start: '2027-01-01', end: '2027-01-01', name: 'Company day', note: '' }] };
    const v = await save('sup', 'settings', h); await save('admin', 'settings', { ...h, list: [] }, v); await denied(save('mem', 'settings', h, null, true));
    assert.ok((await as('mem', 'select * from public.records')).some((r) => r.id === 'holidays'));
  });
  await t.test('không ai ghi thẳng vào bảng', async () => {
    for (const w of ['mem', 'admin']) { await denied(as(w, `update public.records set data = '{}'`)); await denied(as(w, `insert into public.accounts (email, role, member_id) values ('z@x.com','admin','z')`)); await denied(as(w, `delete from public.accounts`)); await denied(as(w, `select private.put_account('z@x.com','Z')`)); await denied(as(w, `select private.write_record('tasks','t1','{}',null,true,false,'x')`)); }
  });
  await t.test('chỉ admin quản lý tài khoản', async () => {
    for (const w of ['mem', 'sup']) { await denied(as(w, `select public.save_account('mem@x.com','Chi','','admin',true)`)); await denied(as(w, `select public.remove_account('admin@x.com')`)); await denied(as(w, 'select * from public.list_accounts()')); await denied(as(w, 'select * from public.accounts')); }
    await db.exec(`update auth.users set last_sign_in_at = now() where email = 'admin@x.com'`);
    assert.deepEqual((await as('admin', 'select email, joined from public.list_accounts()')), [{ email: 'admin@x.com', joined: true }, { email: 'mem@x.com', joined: false }, { email: 'sup@x.com', joined: false }]);
    await denied(as('admin', 'select * from public.accounts'));
    await denied(as('admin', `select public.save_account('admin@x.com','An','','member',true)`), /your own admin/); await denied(as('admin', `select public.remove_account('admin@x.com')`), /your own account/);
    await denied(as('admin', `select public.save_account('q@x.com','Q','','boss',true)`), /check constraint/); await denied(as('admin', `select public.save_account('nope','Q','','member',true)`), /check constraint/);
    await denied(as('sup', `select public.remove_record('members','${mem}',null,true)`), /sign-in account/);
  });
  await t.test('chưa đăng nhập, hoặc phiên đã đăng xuất, thì không thấy gì', async () => {
    await denied(as(null, 'select * from public.records')); await denied(as(null, 'select public.my_account()')); await denied(as(null, `select public.save_record('tasks','x','{"id":"x"}')`));
    assert.equal((await as('mem', 'select * from public.records', [], U.out)).length, 0); await denied(as('mem', `select public.save_record('updates','x','{"id":"x"}')`, [], U.out));
    assert.ok((await as('mem', 'select * from public.records')).length > 3);
  });
  await t.test('hai người cùng sửa thì báo xung đột', async () => {
    const w = await save('sup', 'tasks', { id: 'l1', name: 'A' });
    await assert.rejects(save('admin', 'tasks', { id: 'l1', name: 'B' }), (e) => e.code === 'PT409'); const w2 = await save('admin', 'tasks', { id: 'l1', name: 'B' }, w); assert.ok(w2 > w);
    await assert.rejects(save('sup', 'tasks', { id: 'l1', name: 'C' }, w), (e) => e.code === 'PT409'); await save('sup', 'tasks', { id: 'l1', name: 'C' }, w, true);
    await as('sup', `select public.remove_record('tasks','l1',null,true)`); await assert.rejects(save('admin', 'tasks', { id: 'l1', name: 'D' }, w2), (e) => e.code === 'PT409'); await save('admin', 'tasks', { id: 'l1', name: 'E' });
    const [r] = await as('mem', `select data->>'name' n, deleted from public.records where id='l1'`); assert.deepEqual(r, { n: 'E', deleted: false });
    await assert.rejects(save('sup', 'tasks', { id: 'big', name: 'x'.repeat(70000) }), /too large/); await assert.rejects(as('sup', `select public.save_record('tasks','a','{"id":"b"}')`), /not valid/);
  });
  await t.test('khóa, hạ quyền, xóa có hiệu lực ngay', async () => {
    await as('admin', `select public.save_account('sup@x.com','Binh','Production','member',true)`); await denied(save('sup', 'tasks', { id: 'l9' }));
    await as('admin', `select public.save_account('mem@x.com','Chi','Quality','member',false)`); assert.deepEqual((await as('mem', 'select public.my_account() a'))[0].a, { blocked: 'off' }); assert.equal((await as('mem', 'select * from public.records')).length, 0);
    await as('admin', `select public.remove_account('mem@x.com')`); await as('admin', `select public.save_account('mem@x.com','Chi','Quality','member',true,'${mem}')`);
    assert.equal((await as('mem', 'select public.my_account() a'))[0].a.memberId, mem);
  });
  await t.test('ai cũng đăng ký được, nhưng chờ duyệt thì chưa thấy gì', async () => {
    const list = () => as('admin', 'select email, name, active, pending from public.list_accounts()'), people = async () => (await as('admin', `select data->>'name' n from public.records where coll = 'members' and not deleted`)).map((r) => r.n);
    const before = (await list()).length;
    await register('new1', 'new1@x.com', 'Nam'); assert.equal((await list()).length, before); // chưa xác nhận email thì chưa vào danh sách
    await confirm('new1'); assert.deepEqual((await list())[0], { email: 'new1@x.com', name: 'Nam', active: false, pending: true });
    assert.deepEqual((await as('new1', 'select public.my_account() a'))[0].a, { blocked: 'pending' });
    assert.equal((await as('new1', 'select * from public.records')).length, 0); await denied(save('new1', 'updates', { id: 'x' })); await denied(as('new1', `select public.save_account('new1@x.com','Nam','','admin',true)`)); await denied(as('new1', 'select public.set_auto_approve(true)')); await denied(as('new1', 'select * from private.options'));
    assert.ok(!(await people()).includes('Nam'));
    await save('admin', 'members', { id: 'old-nam', name: 'Nam cu' }); await as('admin', `select public.save_account('new1@x.com','Nam','QA','member',true,'old-nam')`); // duyệt và gắn vào người đã có
    const [{ a }] = await as('new1', 'select public.my_account() a'); assert.equal(a.role, 'member'); assert.equal(a.memberId, 'old-nam'); assert.equal('autoApprove' in a, false); assert.ok((await as('new1', 'select * from public.records')).length); assert.ok((await people()).includes('Nam'));
    await as('admin', `select public.remove_account('new1@x.com')`); assert.equal((await as('new1', 'select public.my_account() a'))[0].a ?? null, null); // bị xóa thì không tự vào lại được
    await db.exec(`update auth.users set last_sign_in_at = now()`); assert.equal((await as('new1', 'select public.my_account() a'))[0].a ?? null, null);
  });
  await t.test('admin có thể bỏ bước duyệt', async () => {
    assert.equal((await as('admin', 'select public.my_account() a'))[0].a.autoApprove, false); await denied(as('sup', 'select public.set_auto_approve(true)'));
    await as('admin', 'select public.set_auto_approve(true)'); await join('new2', 'new2@x.com'); const [{ a }] = await as('new2', 'select public.my_account() a'); assert.equal(a.role, 'member');
    await as('admin', 'select public.set_auto_approve(false)'); await join('out', 'out@x.com'); assert.deepEqual((await as('out', 'select public.my_account() a'))[0].a, { blocked: 'pending' });
  });
  await db.close();
});
