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

// Một nhóm mới tinh: as gọi hàm với tư cách một người, join là đăng ký rồi xác nhận email.
async function open() {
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
  const join = async (who, email, name) => { await register(who, email, name); await confirm(who); };
  await join('admin', 'admin@x.com');
  return { db, as, save, denied, register, confirm, join };
}
test('schema: quyền Admin, Supervisor, Member', { skip: !PGlite && 'chưa cài pglite' }, async (t) => {
  const { db, as, save, denied, register, confirm, join } = await open();
  const [{ a }] = await as('admin', 'select public.my_account() a');
  assert.equal(a.role, 'admin'); assert.equal(a.email, 'admin@x.com'); assert.equal(a.schema, 7);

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

  await t.test('member: gắn thẻ tùy ý vào việc của mình, sai dạng hoặc việc người khác thì không', async () => {
    const id = 'tag1', mine = { ...task, id, tags: ['Line B', 'Khách hàng, đợt 2', '김민준'] }; let w = await save('mem', 'tasks', mine);
    w = await save('mem', 'tasks', { ...mine, tags: ['x'.repeat(40), ...Array.from({ length: 9 }, (_, i) => `t${i}`)] }, w); w = await save('mem', 'tasks', { ...mine, tags: [] }, w); w = await save('mem', 'tasks', { ...task, id }, w);
    for (const tags of ['Line B', null, { a: 1 }, [''], [' '], [5], [['a']], ['x'.repeat(41)], Array.from({ length: 11 }, (_, i) => `t${i}`)]) await denied(save('mem', 'tasks', { ...mine, tags }, w));
    await denied(save('mem', 'tasks', { ...task, id: 't2', memberId: sup, tags: ['x'] }, null, true)); await save('sup', 'tasks', { ...mine, tags: ['By supervisor'] }, w);
    const [r] = await as('mem', `select data from public.records where id = 'tag1'`); assert.deepEqual(r.data.tags, ['By supervisor']);
    assert.equal((await as('mem', `select count(*)::int n from public.records where coll = 'notices' and data ->> 'ref' = 'tag1'`))[0].n, 0); // đổi thẻ thì không báo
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
  await t.test('member: tự đổi tên và bộ phận của mình, không đụng được phần khác hay người khác', async () => {
    const row = async (id) => (await as('admin', 'select data, version::int from public.records where id = $1', [id]))[0], put = (who, id, data, version, force) => save(who, 'members', { ...data, id }, version, force);
    let r = await row(mem), next = { ...r.data, name: 'Chi Le (Le Thi Chi)', role: 'Process', updatedAt: 'now', updatedBy: 'x' };
    let v = await put('mem', mem, next, r.version); r = await row(mem); assert.deepEqual([r.data.name, r.data.role, r.data.updatedBy], ['Chi Le (Le Thi Chi)', 'Process', mem]);
    const { role: _, ...plain } = next; v = await put('mem', mem, plain, v); v = await put('mem', mem, { ...next, role: '' }, v); // bỏ trống bộ phận thì được
    for (const x of [{ name: '' }, { name: '  ' }, { name: null }, { name: 5 }, { name: {} }, { name: 'x'.repeat(201) }, { role: 'x'.repeat(201) }, { role: 5 }, { role: ['admin'] }, { access: 'admin' }, { id2: 'z' }]) await denied(put('mem', mem, { ...next, ...x }, v));
    const { name: __, ...none } = next; await denied(put('mem', mem, none, v)); await denied(put('mem', mem, none, null, true));
    const o = await row(sup); await denied(put('mem', sup, { ...o.data, name: 'Me' }, o.version)); await denied(put('mem', sup, { ...o.data, name: 'Me' }, null, true)); await denied(put('mem', 'm-new', { name: 'New' }, null)); assert.equal((await row(sup)).data.name, o.data.name);
    await denied(as('mem', 'select public.remove_record($1,$2,null,true)', ['members', mem])); assert.equal((await as('mem', 'select public.my_account() a'))[0].a.role, 'member'); // đổi bộ phận không đổi được quyền
    await assert.rejects(put('mem', mem, { ...next, name: 'Old' }, r.version), (e) => e.code === 'PT409'); // admin vừa sửa cùng lúc thì báo xung đột
    await denied(as('mem', `select private.own_profile_ok('{}','{}')`)); const s = await row(sup); await put('sup', sup, { ...s.data, name: 'Binh Tran' }, s.version); assert.equal((await row(sup)).data.name, 'Binh Tran');
    await as('admin', `select public.save_account('sup@x.com','Binh','Production','supervisor',true)`); await as('admin', `select public.save_account('mem@x.com','Chi','Quality','member',true)`); assert.equal((await row(mem)).data.name, 'Chi');
  });
  await t.test('ngày lễ: Supervisor và Admin sửa, Member chỉ xem', async () => {
    const h = { id: 'holidays', list: [{ id: 'h1', start: '2027-01-01', end: '2027-01-01', name: 'Company day', note: '' }] };
    const v = await save('sup', 'settings', h); await save('admin', 'settings', { ...h, list: [] }, v); await denied(save('mem', 'settings', h, null, true));
    assert.ok((await as('mem', 'select * from public.records')).some((r) => r.id === 'holidays'));
  });
  await t.test('giờ làm việc: Supervisor và Admin sửa, Member chỉ xem', async () => {
    const h = { id: 'hours', days: [[480, 1080], [480, 1080], [480, 1080], [480, 1080], [480, 1020], null, null] }, v = await save('sup', 'settings', h); await save('admin', 'settings', h, v); await denied(save('mem', 'settings', h, null, true));
  });
  await t.test('giờ cần cho mỗi việc: member ghi trong việc của mình, chỉ nhận số phút nguyên', async () => {
    const n = { ...task, id: 'need1' }; let w = await save('mem', 'tasks', { ...n, need: 90 }); w = await save('mem', 'tasks', { ...n, need: 60000 }, w); w = await save('mem', 'tasks', { ...n, need: 0 }, w); w = await save('mem', 'tasks', n, w);
    for (const need of [-15, 1.5, 60001, 1e9, '90', null, [90], true]) await denied(save('mem', 'tasks', { ...n, need }, w)); await denied(save('mem', 'tasks', { ...task, id: 't2', memberId: sup, need: 60 }, null, true));
  });
  await t.test('lịch trong ngày: member xếp lịch của mình với việc của mình, ai cũng xem được', async () => {
    const S = (id, task, from, to, more) => ({ id, task, from, to, ...more }), plan = (who, slots, day = '2026-01-02') => ({ id: `${day}_${who}`, date: day, memberId: who, slots }), row = async (id, who = 'admin') => (await as(who, `select data, version::int from public.records where coll = 'plans' and id = $1`, [id]))[0];
    let w = await save('mem', 'plans', plan(mem, [S('a', 't1', 540, 600)])); w = await save('mem', 'plans', plan(mem, [S('a', 't1', 555, 660), S('b', 't1', 0, 1440)]), w); assert.deepEqual([(await row(plan(mem).id, 'sup')).data.slots.length, (await row(plan(mem).id, 'mem')).data.updatedBy], [2, mem]);
    await denied(save('mem', 'plans', plan(sup, [S('a', 't2', 540, 600)]))); await assert.rejects(save('mem', 'plans', { ...plan(sup, []), memberId: mem }), /not valid/); await denied(save('mem', 'plans', plan(mem, [S('a', 't2', 540, 600)]), w)); await denied(save('mem', 'plans', plan(mem, [S('a', 'none', 540, 600)]), w)); // lịch người khác, việc người khác, việc không có
    await denied(save('mem', 'plans', plan(mem, [S('a', 't2', 555, 660)]), w), /access level/); await denied(as('mem', 'select public.remove_record($1,$2,null,true)', ['plans', plan(mem).id])); await denied(as('mem', `select private.plan_shape('{}','x')`)); await denied(as('mem', `select private.member_plan_ok('{}','{}','x')`));
    for (const slots of ['x', null, {}, [S('a', 't1', 600, 600)], [S('a', 't1', 600, 540)], [S('a', 't1', -15, 60)], [S('a', 't1', 1400, 1441)], [S('a', 't1', '540', 600)], [S('a', 't1', 540.5, 600)], [S('a b', 't1', 540, 600)], [S('a', 't1', 540, 600), S('a', 't1', 700, 800)], [S('a', 't1', 540, 600, { sub: 'x y' })], Array.from({ length: 61 }, (_, i) => S(`s${i}`, 't1', i, i + 1))]) await assert.rejects(save('mem', 'plans', plan(mem, slots), w), /not valid|access level/, JSON.stringify(slots)?.slice(0, 80));
    for (const x of [{ id: `2026-01-03_${mem}` }, { date: '2026-13-02', id: `2026-13-02_${mem}` }, { memberId: '', id: '2026-01-02_' }, { date: null }]) await assert.rejects(save('sup', 'plans', { ...plan(mem, []), ...x }, null, true), /not valid/, JSON.stringify(x));
    // Supervisor xếp cho mọi người. Việc đã giao cho người khác: khối cũ dời được, khối mới thì không. Việc nhỏ được giao cũng xếp được.
    await save('sup', 'tasks', { ...task, id: 'p1' }); w = await save('sup', 'plans', plan(mem, [S('a', 'p1', 540, 600)]), w); const p = (await row('p1')) ?? null; assert.equal(p, null);
    await save('sup', 'tasks', { ...task, id: 'p1', memberId: sup }, null, true); w = await save('mem', 'plans', plan(mem, [S('a', 'p1', 480, 600)]), w); await denied(save('mem', 'plans', plan(mem, [S('a', 'p1', 480, 600), S('b', 'p1', 600, 660)]), w));
    await save('sup', 'tasks', { ...task, id: 'p1', memberId: sup, subs: [{ id: 's1', title: 'Photos', memberId: mem, end: '', done: false }] }, null, true); w = await save('mem', 'plans', plan(mem, [S('a', 'p1', 480, 600), S('b', 'p1', 600, 660, { sub: 's1' })]), w); w = await save('mem', 'plans', plan(mem, []), w);
    await assert.rejects(save('mem', 'plans', plan(mem, [S('a', 't1', 540, 600)]), w - 1), (e) => e.code === 'PT409'); assert.equal((await as(null, 'select * from public.records').catch(() => [])).length, 0);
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

test('schema: thông báo, việc nhỏ và Library', { skip: !PGlite && 'chưa cài pglite' }, async (t) => {
  const { db, as, save, denied, join } = await open(), id = {};
  for (const [w, name, role] of [['sup', 'Binh', 'supervisor'], ['mem', 'Chi', 'member'], ['out', 'Dung', 'member']]) { await as('admin', 'select public.save_account($1,$2,$3,$4,true)', [`${w}@x.com`, name, '', role]); await join(w, `${w}@x.com`); }
  for (const w of ['admin', 'sup', 'mem', 'out']) id[w] = (await as(w, 'select public.my_account() a'))[0].a.memberId;
  const get = async (coll, x) => (await as('admin', 'select data, version::int, deleted from public.records where coll = $1 and id = $2', [coll, x]))[0];
  const edit = async (who, coll, x, change) => { const c = await get(coll, x); return save(who, coll, { ...c.data, ...change }, c.version); };
  const news = async (who, kind) => (await as(who, `select data from public.records where coll = 'notices' and not deleted order by version`)).map((r) => r.data).filter((n) => !kind || n.kind === kind);
  const read = async (who) => as(who, 'select public.read_notices($1)', [(await news(who)).map((n) => n.id)]);
  const quiet = async () => { await db.exec(`delete from public.records where coll = 'notices'`); };
  const kinds = async (who) => (await news(who)).map((n) => n.kind).sort().join();
  const task = (x, who, more) => ({ id: x, title: `Task ${x}`, memberId: id[who], start: '2026-01-01', end: '2026-01-05', status: 'todo', progress: 0, ...more });
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

  await t.test('thông báo: chỉ người nhận đọc được, không ai tự tạo hay sửa được', async () => {
    await save('sup', 'tasks', task('a', 'mem'));
    const [n] = await news('mem'); assert.deepEqual([n.kind, n.by, n.ref, n.title, n.end, n.to], ['assigned', id.sup, 'a', 'Task a', '2026-01-05', id.mem]);
    for (const w of ['admin', 'sup', 'out']) assert.equal((await news(w)).length, 0, w);
    for (const w of ['admin', 'mem']) { await denied(save(w, 'notices', { ...n, id: 'fake', to: id.sup })); await denied(save(w, 'notices', { ...n, title: 'x' }, null, true)); await denied(as(w, `select public.remove_record('notices',$1,null,true)`, [n.id])); await denied(as(w, `select private.notify('x','assigned','y','a','{}','{}')`)); }
    await as('out', 'select public.read_notices($1)', [[n.id]]); assert.equal('read' in (await news('mem'))[0], false); // không đánh dấu hộ người khác
    await read('mem'); assert.ok((await news('mem'))[0].read);
    await denied(as(null, 'select public.read_notices($1)', [[n.id]]));
  });
  await t.test('việc của mình: đổi ngày, đổi ưu tiên, giao người khác, xóa', async () => {
    await quiet(); await edit('sup', 'tasks', 'a', { end: '2026-01-07' }); await edit('sup', 'tasks', 'a', { end: '2026-01-09', priority: 'high', important: 'low' });
    let l = await news('mem'); assert.equal(l.length, 1); assert.deepEqual([l[0].kind, l[0].was, l[0].now], ['changed', { end: '2026-01-05', priority: 'normal' }, { end: '2026-01-09', priority: 'high' }]); // gộp hai lần sửa, Important trống và low là một
    await edit('sup', 'tasks', 'a', { end: '2026-01-05', priority: 'normal' }); assert.equal((await news('mem')).length, 0); // trả lại như cũ
    await edit('sup', 'tasks', 'a', { title: 'Renamed', note: 'x' }); assert.equal((await news('mem')).length, 0);
    await edit('mem', 'tasks', 'a', { priority: 'high' }); assert.equal((await news('mem')).length + (await news('sup')).length, 0); // tự mình sửa thì không báo
    await edit('sup', 'tasks', 'a', { memberId: id.out }); assert.equal(await kinds('mem'), 'taken'); assert.equal((await news('mem'))[0].now, id.out); assert.equal(await kinds('out'), 'assigned');
    await as('admin', `select public.remove_record('tasks','a',null,true)`); l = await news('out'); assert.deepEqual(l.map((n) => [n.kind, n.title]), [['deleted', 'Renamed']]); assert.equal(await kinds('mem'), '');
    await save('sup', 'tasks', task('s', 'sup')); assert.equal(await kinds('sup'), '');
  });
  await t.test('vấn đề của nhóm: Blocked, xong, quá hạn chỉ báo Supervisor và Admin', async () => {
    await quiet(); await save('mem', 'tasks', task('b', 'mem')); assert.equal(await kinds('admin'), '');
    await edit('mem', 'tasks', 'b', { status: 'blocked', progress: 10 }); await edit('mem', 'tasks', 'b', { blocker: 'No parts' });
    for (const w of ['admin', 'sup']) assert.deepEqual((await news(w)).map((n) => [n.kind, n.why, n.who]), [['blocked', 'No parts', id.mem]]); assert.equal(await kinds('out'), '');
    await read('admin'); await edit('mem', 'tasks', 'b', { status: 'doing', blocker: '' }); assert.equal(await kinds('sup'), ''); assert.equal(await kinds('admin'), 'blocked'); // hết kẹt thì bỏ thông báo chưa đọc
    await edit('sup', 'tasks', 'b', { status: 'done', progress: 100 }); assert.equal(await kinds('sup'), ''); assert.equal(await kinds('admin'), 'blocked,done');
    await quiet(); await save('mem', 'tasks', task('l1', 'mem', { start: day(-9), end: day(-2) })); await save('mem', 'tasks', task('l2', 'mem', { start: day(-90), end: day(-60) })); await save('mem', 'tasks', task('l3', 'mem', { end: day(3) }));
    await as('mem', 'select public.daily_check($1)', [day(0)]); assert.equal(await kinds('admin'), '');
    for (let i = 0; i < 2; i++) await as('sup', 'select public.daily_check($1)', [day(0)]); for (const w of ['admin', 'sup']) assert.deepEqual((await news(w)).map((n) => [n.kind, n.ref, n.end]), [['late', 'l1', day(-2)]]);
    await edit('sup', 'tasks', 'l1', { end: day(4) }); assert.equal(await kinds('admin'), ''); await edit('sup', 'tasks', 'l1', { end: day(-1) }); await as('admin', 'select public.daily_check($1)', [day(0)]); assert.equal(await kinds('admin'), 'late'); // hạn mới lại quá thì báo lại
    for (const d of ['2020-01-01', 'x', null]) await assert.rejects(as('admin', 'select public.daily_check($1)', [d]), /date on this computer/);
    await db.exec(`update public.records set updated_at = now() - interval '15 days' where coll = 'notices'`); await read('sup'); await db.exec(`update public.records set updated_at = now() - interval '15 days' where coll = 'notices'`); await as('sup', 'select public.daily_check($1)', [day(0)]); assert.equal(await kinds('admin'), 'late'); assert.equal((await db.query(`select 1 from public.records where coll = 'notices' and deleted`)).rows.length, 0);
  });
  await t.test('phê duyệt: báo người duyệt, trả lời xong thì báo người xin và bỏ thông báo của người duyệt', async () => {
    await quiet(); await save('mem', 'tasks', task('c', 'mem')); const dates = { by: id.mem, at: 'a1', start: '2026-01-01', end: '2026-01-09', why: 'late parts' };
    await edit('mem', 'tasks', 'c', { asks: { dates } }); for (const w of ['admin', 'sup']) assert.deepEqual((await news(w)).map((n) => [n.kind, n.ask, n.askAt, n.by]), [['ask', 'dates', 'a1', id.mem]]); assert.equal(await kinds('mem'), '');
    await edit('mem', 'tasks', 'c', { asks: { dates: { ...dates, at: 'a2' } } }); assert.deepEqual((await news('sup')).map((n) => n.askAt), ['a2']); // gửi lại thì thay thông báo cũ
    await as('sup', `select public.decide_request('c','dates',true,'a2')`); assert.equal(await kinds('admin'), ''); const [n] = await news('mem'); assert.deepEqual([n.kind, n.ask, n.ok, n.by, n.now], ['answer', 'dates', true, id.sup, { start: '2026-01-01', end: '2026-01-09' }]); assert.equal((await news('mem')).length, 1);
    // giao việc: người được giao cũng nhận yêu cầu
    await quiet(); await edit('mem', 'tasks', 'c', { asks: { assign: { by: id.mem, at: 'b1', to: id.out } } }); assert.equal(await kinds('out'), 'ask'); await as('out', `select public.decide_request('c','assign',false,'b1')`); assert.equal(await kinds('out'), ''); assert.equal((await news('mem'))[0].ok, false); assert.equal(await kinds('sup'), '');
    await quiet(); await edit('mem', 'tasks', 'c', { asks: { assign: { by: id.mem, at: 'b2', to: id.out } } }); await as('admin', `select public.decide_request('c','assign',true,'b2')`); assert.deepEqual((await news('out')).map((x) => [x.kind, x.by]), [['assigned', id.mem]]); assert.equal(await kinds('mem'), 'answer');
    // rút lại, xóa
    await quiet(); await edit('out', 'tasks', 'c', { asks: { remove: { by: id.out, at: 'c1' } } }); await edit('out', 'tasks', 'c', { asks: {} }); assert.equal(await kinds('sup'), ''); await edit('out', 'tasks', 'c', { asks: { remove: { by: id.out, at: 'c2' } } }); await as('sup', `select public.decide_request('c','remove',true,'c2')`); assert.equal(await kinds('out'), 'answer'); assert.equal(await kinds('admin'), '');
  });
  await t.test('người mới chờ duyệt: báo Admin, duyệt xong thì bỏ', async () => {
    await quiet(); await join('new1', 'new1@x.com', 'Nam'); assert.deepEqual((await news('admin')).map((n) => [n.kind, n.title, n.ref]), [['account', 'Nam', 'new1@x.com']]); assert.equal(await kinds('sup'), '');
    await as('admin', `select public.save_account('new1@x.com','Nam','','member',true)`); assert.equal(await kinds('admin'), ''); await join('new2', 'new2@x.com', 'Mai'); assert.equal(await kinds('admin'), 'account'); await as('admin', `select public.remove_account('new2@x.com')`); assert.equal(await kinds('admin'), '');
  });

  const sub = (x, more) => ({ id: x, title: `Sub ${x}`, done: false, ...more }), tick = (who, x, s, on) => as(who, 'select public.tick_sub($1,$2,$3) v', [x, s, on]);
  await t.test('việc nhỏ: member tự thêm trong việc của mình, giao người khác thì phải xin', async () => {
    await quiet(); await save('mem', 'tasks', task('d', 'mem', { subs: [sub('1'), sub('2', { memberId: id.mem, end: '2026-01-03' })] }));
    for (const subs of [{}, 'x', [sub('1'), sub('1')], [sub('')], [sub('a b')], [sub('1', { title: ' ' })], [sub('1', { title: 'x'.repeat(201) })], [sub('1', { done: 'yes' })], [sub('1', { end: 'soon' })], [sub('1', { memberId: id.out })], [null], Array.from({ length: 101 }, (_, i) => sub(`${i}`))]) await denied(edit('mem', 'tasks', 'd', { subs }));
    await denied(edit('out', 'tasks', 'd', { subs: [] }));
    const ask = (to, at, key = 'sub_1') => edit('mem', 'tasks', 'd', { asks: { [key]: { by: id.mem, at, to } } });
    await denied(ask(id.out, 'x', 'sub_9')); await denied(ask(id.mem, 'x')); await denied(ask('nobody', 'x'));
    await ask(id.out, 's1'); assert.equal(await kinds('out'), 'ask'); await denied(as('mem', `select public.decide_request('d','sub_1',true,'s1')`)); await as('out', `select public.decide_request('d','sub_1',true,'s1')`);
    const d = (await get('tasks', 'd')).data; assert.deepEqual(d.subs.map((s) => s.memberId), [id.out, id.mem]); assert.deepEqual([d.memberId, d.asks], [id.mem, {}]); const [n] = await news('mem'); assert.deepEqual([n.kind, n.ask, n.ok, n.sub], ['answer', 'sub_1', true, 'Sub 1']);
    await edit('mem', 'tasks', 'd', { subs: d.subs.map((s) => ({ ...s, title: 'Kept' })) }); // giữ người cũ thì không cần xin lại
    await ask(id.out, 's2', 'sub_2'); await edit('mem', 'tasks', 'd', { subs: [d.subs[0]] }); await assert.rejects(as('sup', `select public.decide_request('d','sub_2',true,'s2')`), /was removed/); await as('sup', `select public.decide_request('d','sub_2',false,'s2')`);
  });
  await t.test('việc nhỏ: người giữ đánh dấu xong, % và trạng thái tự đổi', async () => {
    await quiet(); await save('sup', 'tasks', task('e', 'mem', { subs: [sub('1', { memberId: id.out }), sub('2', { memberId: id.out }), sub('3')] })); assert.deepEqual((await news('out')).map((n) => [n.kind, n.sub, n.n, n.end]), [['sub', 'Sub 1', 2, '2026-01-05']]); assert.equal(await kinds('mem'), 'assigned');
    await denied(tick('out', 'e', '3', true)); await assert.rejects(tick('out', 'e', '9', true), /was removed/); await denied(tick(null, 'e', '1', true));
    await tick('out', 'e', '1', true); let d = (await get('tasks', 'e')).data; assert.deepEqual([d.progress, d.status, d.subs[0].doneBy, d.subs.length], [33, 'doing', id.out, 3]); assert.deepEqual((await news('mem')).map((n) => [n.kind, n.sub]).at(-1), ['subdone', 'Sub 1']);
    const v1 = (await get('tasks', 'e')).version; await tick('out', 'e', '1', true); assert.equal((await get('tasks', 'e')).version, v1); // đã xong sẵn thì không ghi lại
    await edit('mem', 'tasks', 'e', { status: 'blocked', blocker: 'Wait' }); await tick('mem', 'e', '3', true); d = (await get('tasks', 'e')).data; assert.deepEqual([d.progress, d.status, d.blocker], [67, 'blocked', 'Wait']);
    await quiet(); await tick('out', 'e', '2', true); d = (await get('tasks', 'e')).data; assert.deepEqual([d.progress, d.status, d.blocker], [100, 'done', '']); assert.equal(await kinds('sup'), 'done');
    await tick('sup', 'e', '2', false); d = (await get('tasks', 'e')).data; assert.deepEqual([d.progress, d.status, d.subs[1].doneBy], [67, 'doing', undefined]); await tick('sup', 'e', '1', false); await tick('sup', 'e', '3', false); d = (await get('tasks', 'e')).data; assert.deepEqual([d.progress, d.status], [0, 'doing']);
    await quiet(); await as('sup', `select public.remove_record('tasks','e',null,true)`); assert.deepEqual((await news('out')).map((n) => [n.kind, n.sub]), [['deleted', 'Sub 1']]);
  });

  const node = (x, parent, more) => ({ id: x, parent, name: `Doc ${x}`, note: '', links: [], ...more }), ask = (kind, by, at, set) => ({ ask: { kind, by: id[by], at, ...(set ? { set } : {}) } }), answer = (who, items, ok) => as(who, 'select public.decide_library($1,$2)', [items, ok]);
  await t.test('Library: Supervisor dựng nhánh, member chỉ đề xuất', async () => {
    await quiet(); await save('sup', 'library', node('r', '', { links: ['https://a.b/c'] })); await save('sup', 'library', node('r1', 'r')); assert.equal((await get('library', 'r')).data.by, id.sup); assert.equal(await kinds('admin'), '');
    for (const x of [{ name: '' }, { name: 'x'.repeat(201) }, { links: ['javascript:alert(1)'] }, { links: 'x' }, { parent: undefined }, { parent: 'nope' }, { note: 'x'.repeat(2001) }]) await assert.rejects(save('sup', 'library', node('bad', 'r', x)), /name of up to|not available/);
    await assert.rejects(edit('sup', 'library', 'r', { parent: 'r1' }), /not available/); await assert.rejects(edit('sup', 'library', 'r', { parent: 'r' }), /not available/); // không đặt vào chính nhánh của mình
    await denied(save('mem', 'library', node('m0', 'r'))); await denied(save('mem', 'library', node('m0', 'r', ask('add', 'out', 'a')))); await denied(save('mem', 'library', node('m0', 'r', { ...ask('add', 'mem', 'a'), approvedBy: id.sup }))); await denied(edit('mem', 'library', 'r', { name: 'Mine' })); await denied(as('mem', `select public.remove_record('library','r1',null,true)`));
    await save('mem', 'library', node('m1', 'r', ask('add', 'mem', 'a'))); await save('mem', 'library', node('m2', 'm1', ask('add', 'mem', 'b'))); // nhánh mới dưới nhánh mới của mình
    await assert.rejects(save('out', 'library', node('o1', 'm1', ask('add', 'out', 'a'))), /not available/); await assert.rejects(save('sup', 'library', node('s1', 'm1')), /not available/); await denied(edit('out', 'library', 'm1', { name: 'x' }));
    for (const w of ['admin', 'sup']) assert.deepEqual((await news(w)).map((n) => [n.kind, n.by, n.title]), [['lib-ask', id.mem, 'Doc m2']]); // hai đề xuất, một dòng thông báo
    await edit('mem', 'library', 'm2', { name: 'Better', ...ask('add', 'mem', 'b2') }); await assert.rejects(answer('sup', [{ id: 'm1', at: 'a' }, { id: 'm2', at: 'b' }], true), /changed, answered/); assert.equal('ask' in (await get('library', 'm1')).data, true); // duyệt theo bản cũ thì không nhận
    await assert.rejects(answer('sup', [{ id: 'm2', at: 'b2' }], true), /Approve that one first/); for (const w of ['mem', 'out']) await denied(answer(w, [{ id: 'm1', at: 'a' }], true));
    await answer('sup', [{ id: 'm1', at: 'a' }, { id: 'm2', at: 'b2' }], true); const m = (await get('library', 'm2')).data; assert.deepEqual([m.name, 'ask' in m, m.approvedBy, m.updatedBy, m.by], ['Better', false, id.sup, id.mem, id.mem]);
    assert.deepEqual((await news('mem')).map((n) => [n.kind, n.ok, n.n, n.title]), [['lib-answer', true, 2, 'Doc m1']]); assert.equal(await kinds('admin'), '');
  });
  await t.test('Library: đề xuất sửa, xóa, rút lại', async () => {
    await quiet(); const e = (set, at = 'e1', who = 'mem', x = 'r1') => edit(who, 'library', x, ask('edit', who, at, set));
    for (const set of [{}, { by: 'x' }, { name: '' }, { links: ['x'] }, { parent: 'nope' }, { parent: 'r1' }]) await denied(e(set)); await denied(edit('mem', 'library', 'r1', { ask: { kind: 'own', by: id.mem, at: 'x' } })); await denied(edit('mem', 'library', 'r1', { ask: 'x' }));
    await e({ name: 'New name', links: ['https://a.b/new.pdf'] }); assert.equal((await get('library', 'r1')).data.name, 'Doc r1'); await denied(e({ name: 'Other' }, 'o1', 'out')); await assert.rejects(edit('sup', 'library', 'r1', { ask: undefined }), /Approve or decline/);
    await edit('sup', 'library', 'r1', { note: 'Checked' }); await answer('admin', [{ id: 'r1', at: 'e1' }], true); let d = (await get('library', 'r1')).data; assert.deepEqual([d.name, d.note, d.links, d.approvedBy, 'ask' in d], ['New name', 'Checked', ['https://a.b/new.pdf'], id.admin, false]); // chỉ đổi phần được xin
    await e({ name: 'No' }, 'e2'); await answer('sup', [{ id: 'r1', at: 'e2' }], false); d = (await get('library', 'r1')).data; assert.deepEqual([d.name, 'ask' in d], ['New name', false]);
    await quiet(); await e({ name: 'Back' }, 'e3'); await denied(answer('out', [{ id: 'r1', at: 'e3' }], false)); await answer('mem', [{ id: 'r1', at: 'e3' }], false); assert.equal(await kinds('sup') + await kinds('mem'), ''); // tự rút
    await save('mem', 'library', node('m3', 'r1', ask('add', 'mem', 'x1'))); await save('mem', 'library', node('m4', 'm3', ask('add', 'mem', 'x2'))); await answer('sup', [{ id: 'm3', at: 'x1' }], false); assert.deepEqual([(await get('library', 'm3')).deleted, (await get('library', 'm4')).deleted], [true, true]); await denied(save('mem', 'library', node('m3', 'r1', ask('add', 'mem', 'x3'))));
    await edit('out', 'library', 'm1', ask('remove', 'out', 'd1')); await answer('sup', [{ id: 'm1', at: 'd1' }], true); assert.deepEqual([(await get('library', 'm1')).deleted, (await get('library', 'm2')).deleted, (await get('library', 'r1')).deleted], [true, true, false]); // xóa cả nhánh con
    await save('mem', 'library', node('m5', 'r1', ask('add', 'mem', 'y1'))); assert.equal(await kinds('sup'), 'lib-ask'); await as('sup', `select public.remove_record('library','r',null,true)`); for (const x of ['r', 'r1', 'm5']) assert.equal((await get('library', x)).deleted, true, x); assert.equal(await kinds('sup'), '');
  });
  await t.test('việc lặp lại: member bật trong việc của mình, tới ngày thì ai mở app cũng tạo được, đúng một việc', async () => {
    const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), now = day(0), rule = (more) => ({ every: 'week', on: [1], len: 1, work: true, day: day(-7), ...more });
    const next = (who, x, d, start = d, end = start, at = now) => as(who, 'select public.repeat_task($1,$2,$3,$4,$5)', [x, d, start, end, at]), rep = (more) => task('rep', 'mem', { start: day(-7), end: day(-6), tags: ['Audit'], need: 90, note: 'Check list', status: 'blocked', blocker: 'Wait', progress: 50, subs: [sub('1', { done: true, doneBy: id.mem, doneAt: 'x', end: day(-6) }), sub('2', { memberId: id.mem })], ...more });
    await quiet(); await save('mem', 'tasks', rep({ series: 'rep', repeat: rule() }));
    for (const more of [{ series: 'other', repeat: rule() }, { repeat: rule() }, { series: 'rep', repeat: 'week' }, { series: 'rep', repeat: rule({ every: 'year' }) }, { series: 'rep', repeat: rule({ len: 61 }) }, { series: 'rep', repeat: rule({ len: -1 }) }, { series: 'rep', repeat: rule({ day: 'soon' }) }, { series: 'rep', repeat: rule({ x: 'y'.repeat(300) }) }]) await denied(save('mem', 'tasks', { ...rep(more), id: 'rep9' })), await denied(save('mem', 'tasks', rep(more), null, true));
    await denied(edit('mem', 'tasks', 'rep', { series: 'rep9' })); await denied(edit('out', 'tasks', 'rep', { repeat: undefined })); // mã chuỗi không đổi được, việc của người khác không dừng được
    await edit('mem', 'tasks', 'rep', { asks: { dates: { by: id.mem, at: 'a', start: day(-7), end: day(3) } } }); await quiet();
    for (const [d, s, e, at] of [[day(1)], [day(-7)], [day(-8)], [day(0), day(1)], [day(0), day(-1)], [day(0), day(0), day(-1)], [day(0), day(0), day(200)], ['x', day(0)], [day(0), day(0), day(0), day(5)]]) await assert.rejects(next('out', 'rep', d, s, e, at), /not valid|Check the date/, `${d} ${s} ${e} ${at}`);
    await denied(next(null, 'rep', now)); const stamp = (await get('tasks', 'rep')).data.updatedAt;
    await next('out', 'rep', now, now, day(1)); const nid = `rep-${now.replaceAll('-', '')}`, n = (await get('tasks', nid)).data, was = (await get('tasks', 'rep')).data;
    assert.deepEqual([n.id, n.title, n.memberId, n.start, n.end, n.status, n.progress, n.series, n.repeat.day, n.repeat.every, n.tags, n.need, n.note, 'asks' in n, 'blocker' in n], [nid, was.title, id.mem, now, day(1), 'todo', 0, 'rep', now, 'week', ['Audit'], 90, 'Check list', false, false]);
    assert.deepEqual(n.subs, [{ id: '1', title: 'Sub 1', done: false, end: day(1), memberId: '' }, { id: '2', title: 'Sub 2', done: false, end: '', memberId: id.mem }]);
    assert.deepEqual(['repeat' in was, was.series, was.progress, was.updatedAt], [false, 'rep', 50, stamp]); for (const w of ['mem', 'sup', 'admin']) assert.equal(await kinds(w), '', w); // luật chuyển sang việc mới, không báo ai
    await next('mem', 'rep', now); await next('sup', nid, now).catch(() => {}); assert.equal((await as('admin', `select count(*)::int n from public.records where coll = 'tasks' and data ->> 'series' = 'rep'`))[0].n, 2); // gọi lại không tạo thêm
    await edit('mem', 'tasks', nid, { repeat: undefined }); await next('mem', nid, now); assert.equal('repeat' in (await get('tasks', nid)).data, false); await edit('mem', 'tasks', nid, { repeat: rule({ every: 'day', day: now }) }); // dừng rồi bật lại, vẫn cùng chuỗi
    await save('mem', 'updates', { id: `${now}_u`, date: now, memberId: id.mem, taskId: nid, done: 'x', progress: 10 }); // báo cáo cho việc vừa được tạo
  });
  await t.test('gộp thẻ: Supervisor và Admin đổi trên mọi việc một lần, member thì không', async () => {
    const merge = async (who, from, to) => (await as(who, 'select public.merge_tags($1,$2) n', [from, to]))[0].n, tags = async (x) => (await get('tasks', x)).data.tags;
    await save('sup', 'tasks', task('g1', 'mem', { tags: ['QC', 'Line B', 'quality'] })); await save('sup', 'tasks', task('g2', 'sup', { tags: ['Quality'] })); await save('sup', 'tasks', task('g3', 'mem', { tags: ['Khác'] })); await save('sup', 'tasks', task('g4', 'mem')); await quiet();
    const v3 = (await get('tasks', 'g3')).version, at = (await get('tasks', 'g1')).data.updatedAt; await denied(merge('mem', ['QC'], 'Quality')); await denied(merge(null, ['QC'], 'Quality'));
    assert.equal(await merge('sup', ['QC', 'quality', 'Quality'], ' Quality '), 2); assert.deepEqual([await tags('g1'), await tags('g2'), (await get('tasks', 'g3')).version, (await get('tasks', 'g1')).data.updatedAt], [['Quality', 'Line B'], ['Quality'], v3, at]); // không trùng thẻ, giữ thứ tự, không đụng việc khác
    assert.equal(await merge('admin', ['Quality'], ''), 2); assert.deepEqual([await tags('g1'), await tags('g2')], [['Line B'], []]); assert.equal(await merge('admin', ['Nope'], 'x'), 0); for (const w of ['mem', 'sup', 'admin']) assert.equal(await kinds(w), '', w);
    await assert.rejects(merge('sup', ['Khác'], 'x'.repeat(41)), /40 characters/); await assert.rejects(merge('sup', [], 'x'), /40 characters/);
  });
  await t.test('sửa trên bản cũ thì báo xung đột, không báo thiếu quyền', async () => {
    await save('sup', 'tasks', task('z', 'mem')); const old = await get('tasks', 'z'); await edit('sup', 'tasks', 'z', { end: '2026-01-08' });
    await assert.rejects(save('mem', 'tasks', { ...old.data, title: 'Mine' }, old.version), (e) => e.code === 'PT409');
  });
  await db.close();
});
