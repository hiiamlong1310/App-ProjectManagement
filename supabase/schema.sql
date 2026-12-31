-- Cơ sở dữ liệu cho app Project Management trên Supabase.
-- Dán toàn bộ file này vào SQL Editor rồi bấm Run. Chạy lại nhiều lần không mất dữ liệu.
--
-- Nguyên tắc: trình duyệt chỉ được ĐỌC bảng. Mọi thao tác ghi đi qua các hàm bên dưới,
-- hàm tự kiểm tra quyền, nên sửa mã trên trình duyệt cũng không vượt quyền được.

create schema if not exists private;

-- ---------- Bảng ----------
-- Danh sách tài khoản. Ai cũng đăng ký được, nhưng chỉ người có active = true mới xem được dữ liệu.
-- pending = true: đã đăng ký và xác nhận email, đang chờ admin duyệt.
create table if not exists public.accounts (
  email      text primary key check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role       text not null default 'member' check (role in ('admin', 'supervisor', 'member')),
  active     boolean not null default true,
  member_id  text not null unique,
  user_id    uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.accounts add column if not exists name text;
alter table public.accounts add column if not exists pending boolean not null default false;

-- Cài đặt chung, chỉ có một dòng. auto_approve = true: người đăng ký vào được ngay với quyền Member.
create table if not exists private.options (one boolean primary key default true check (one), auto_approve boolean not null default false);
insert into private.options default values on conflict do nothing;

-- Toàn bộ dữ liệu của app: mỗi dòng là một bản ghi JSON.
-- version tăng dần trên cả bảng: vừa để phát hiện hai người cùng sửa, vừa để chỉ tải phần mới thay đổi.
-- Xóa chỉ đánh dấu deleted, nên admin vẫn lấy lại được trong Table Editor.
create sequence if not exists public.records_version;
create table if not exists public.records (
  coll       text not null,
  id         text not null check (id ~ '^[A-Za-z0-9_-]{1,120}$'),
  data       jsonb not null,
  version    bigint not null,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (coll, id)
);
create unique index if not exists records_version_idx on public.records (version);
-- library: sơ đồ nhánh tài liệu. plans: lịch làm việc, mỗi người mỗi ngày một dòng. notices: thông báo, mỗi dòng của đúng một người nhận (to).
alter table public.records drop constraint if exists records_coll_check;
alter table public.records add constraint records_coll_check check (coll in ('settings', 'members', 'tasks', 'updates', 'library', 'plans', 'notices'));

-- ---------- Ai đang gọi ----------
-- Phiên đăng nhập phải còn trong auth.sessions: đổi mật khẩu, đăng xuất hoặc khóa tài khoản có hiệu lực ngay.
create or replace function private.my_row() returns public.accounts
language sql stable security definer set search_path = '' as $$
  select a.* from public.accounts a
  where a.user_id = (select auth.uid())
    and exists (select 1 from auth.sessions s
                where s.user_id = a.user_id and s.id = nullif((select auth.jwt()) ->> 'session_id', '')::uuid)
$$;
create or replace function private.me() returns public.accounts
language sql stable security definer set search_path = '' as $$ select r.* from private.my_row() r where r.active $$;
create or replace function private.my_role() returns text
language sql stable security definer set search_path = '' as $$ select (private.me()).role $$;
create or replace function private.my_member() returns text
language sql stable security definer set search_path = '' as $$ select (private.me()).member_id $$;

-- ---------- Quyền đọc ----------
alter table public.accounts enable row level security;
alter table public.records enable row level security;
drop policy if exists "Team reads records" on public.records;
create policy "Team reads records" on public.records for select to authenticated
  using ((select private.my_role()) is not null and (coll <> 'notices' or data ->> 'to' = (select private.my_member()))); -- thông báo: chỉ người nhận đọc được
-- accounts không có policy nào: trình duyệt không đọc thẳng được, chỉ admin xem qua hàm list_accounts.

revoke all on public.accounts, public.records from public, anon, authenticated;
revoke all on sequence public.records_version from public, anon, authenticated;
grant select on public.records to authenticated;

-- ---------- Ghi bản ghi ----------
-- Hàm nội bộ, không kiểm tra quyền. p_version: bản mà người dùng đã đọc, để trống nếu là bản ghi mới.
create or replace function private.write_record(p_coll text, p_id text, p_data jsonb, p_version bigint, p_force boolean, p_deleted boolean, p_by text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare cur public.records; v bigint;
begin
  select * into cur from public.records where coll = p_coll and id = p_id;
  if not p_force and (case when cur.deleted is false then cur.version end) is distinct from p_version then
    raise exception 'conflict' using errcode = 'PT409';
  end if;
  v := nextval('public.records_version');
  insert into public.records as r (coll, id, data, version, deleted, updated_at, updated_by)
  values (p_coll, p_id, p_data, v, p_deleted, now(), p_by)
  on conflict (coll, id) do update
    set data = excluded.data, version = excluded.version, deleted = excluded.deleted, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return v;
end $$;

create or replace function private.stamp() returns text
language sql stable set search_path = '' as $$ select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Các phần member được tự sửa trong công việc của mình. Ngày và người phụ trách thì phải xin duyệt (asks). Việc nhỏ (subs) kiểm tra riêng ở subs_ok.
create or replace function private.locked_part(p_task jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select p_task - array['title', 'priority', 'important', 'tags', 'blocker', 'progress', 'status', 'note', 'links', 'asks', 'subs', 'series', 'repeat', 'need', 'updatedAt', 'updatedBy'] $$;
-- Thẻ (tag): tối đa 10 thẻ, mỗi thẻ 1 đến 40 ký tự, viết gì cũng được.
create or replace function private.tags_ok(p_task jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when not p_task ? 'tags' then true when jsonb_typeof(p_task -> 'tags') <> 'array' then false
    else jsonb_array_length(p_task -> 'tags') <= 10 and not exists (select 1 from jsonb_array_elements(p_task -> 'tags') x where jsonb_typeof(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 40) end
$$;
-- Giờ cần để làm xong: số phút nguyên, tối đa 1000 giờ. Không ghi cũng được.
create or replace function private.need_ok(p_task jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when not p_task ? 'need' then true when jsonb_typeof(p_task -> 'need') <> 'number' then false else p_task ->> 'need' ~ '^\d{1,5}$' and (p_task ->> 'need')::numeric <= 60000 end
$$;
-- Việc lặp lại: series là mã chung của cả chuỗi, bằng mã của việc đầu tiên và không đổi được nữa. repeat là luật lặp, chỉ nằm ở việc mới nhất.
create or replace function private.repeat_ok(p_new jsonb, p_old jsonb, p_id text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((p_new -> 'series' is not distinct from p_old -> 'series' or (coalesce(p_old ->> 'series', '') = '' and p_new ->> 'series' = p_id))
    and case when not p_new ? 'repeat' then true when jsonb_typeof(p_new -> 'repeat') <> 'object' then false
      else coalesce(p_new ->> 'series', '') <> '' and length((p_new -> 'repeat')::text) <= 300 and p_new -> 'repeat' ->> 'every' in ('day', 'week', 'month')
        and p_new -> 'repeat' ->> 'len' ~ '^\d{1,2}$' and (p_new -> 'repeat' ->> 'len')::int <= 60 and p_new -> 'repeat' ->> 'day' ~ '^\d{4}-\d{2}-\d{2}$' end, false)
$$;
create or replace function private.is_range(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p ->> 'start' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' and p ->> 'end' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' and p ->> 'start' <= p ->> 'end', false)
$$;
create or replace function private.is_member(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.records where coll = 'members' and id = p_id and not deleted) $$;
create or replace function private.subs_of(p_task jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select case when jsonb_typeof(p_task -> 'subs') = 'array' then p_task -> 'subs' else '[]' end $$;
create or replace function private.asks_of(p_task jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select case when jsonb_typeof(p_task -> 'asks') = 'object' then p_task -> 'asks' else '{}' end $$;

-- Việc nhỏ trong công việc: subs = [{ id, title, memberId, end, done, doneBy, doneAt }]. Member tự thêm, sửa, đánh dấu xong trong việc của mình.
-- Giao việc nhỏ cho người khác thì phải xin duyệt (asks.sub_<id>), nên ở đây chỉ nhận người cũ, chính mình, hoặc để trống.
create or replace function private.subs_ok(p_new jsonb, p_old jsonb, p_me text) returns boolean
language sql immutable set search_path = '' as $$
  select (not p_new ? 'subs' or jsonb_typeof(p_new -> 'subs') = 'array') and jsonb_array_length(private.subs_of(p_new)) <= 100
    and (select count(*) = count(distinct s ->> 'id') from jsonb_array_elements(private.subs_of(p_new)) s)
    and not exists (select 1 from jsonb_array_elements(private.subs_of(p_new)) s where not coalesce(
      s ->> 'id' ~ '^[A-Za-z0-9_-]{1,60}$' and length(btrim(s ->> 'title')) between 1 and 200 and jsonb_typeof(s -> 'done') = 'boolean'
      and coalesce(s ->> 'end', '') ~ '^(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))?$'
      and (coalesce(s ->> 'memberId', '') in ('', p_me) or s ->> 'memberId' = (select o ->> 'memberId' from jsonb_array_elements(private.subs_of(p_old)) o where o ->> 'id' = s ->> 'id' limit 1)), false))
$$;

-- Yêu cầu chờ duyệt nằm trong công việc, ở asks: mỗi loại tối đa một yêu cầu.
--   dates: đổi ngày; remove: xóa; assign: giao cho người khác; sub_<id>: giao một việc nhỏ cho người khác. by là người xin.
-- Member chỉ thêm được yêu cầu đứng tên mình, và rút được yêu cầu trong việc của mình.
drop function if exists private.asks_ok(jsonb, jsonb, text);
create or replace function private.asks_ok(p_new jsonb, p_old jsonb, p_me text, p_subs jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select jsonb_typeof(coalesce(p_new, '{}')) = 'object' and not exists (
    select 1 from jsonb_each(case when jsonb_typeof(p_new) = 'object' then p_new else '{}' end) a
    where a.value is distinct from p_old -> a.key and not coalesce(a.value ->> 'by' = p_me and case
      when a.key = 'dates' then private.is_range(a.value)
      when a.key = 'remove' then true
      when a.key = 'assign' then a.value ->> 'to' <> p_me and private.is_member(a.value ->> 'to')
      when a.key like 'sub\_%' then a.value ->> 'to' <> p_me and private.is_member(a.value ->> 'to') and exists (select 1 from jsonb_array_elements(p_subs) s where 'sub_' || (s ->> 'id') = a.key)
      else false end, false))
$$;
-- Member tạo việc mới (đứng tên mình) hoặc sửa việc của mình.
create or replace function private.member_task_ok(p_new jsonb, p_id text, p_me text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare cur public.records;
begin
  select * into cur from public.records where coll = 'tasks' and id = p_id;
  if p_new ->> 'memberId' is distinct from p_me or length(btrim(coalesce(p_new ->> 'title', ''))) not between 1 and 200
    or coalesce(p_new ->> 'priority', 'normal') not in ('high', 'normal', 'low') or coalesce(p_new ->> 'important', 'low') not in ('high', 'low')
    or length(coalesce(p_new ->> 'blocker', '')) > 300 or not private.tags_ok(p_new) or not private.need_ok(p_new) or not private.repeat_ok(p_new, cur.data, p_id) or not private.subs_ok(p_new, cur.data, p_me) then return false; end if;
  if cur.id is null then
    return private.is_range(p_new) and coalesce(p_new ->> 'status' in ('todo', 'doing', 'blocked', 'done'), false) and not p_new ? 'answer' and private.asks_ok(p_new -> 'asks', null, p_me, private.subs_of(p_new));
  end if;
  return not cur.deleted and private.locked_part(cur.data) = private.locked_part(p_new) and private.asks_ok(p_new -> 'asks', cur.data -> 'asks', p_me, private.subs_of(p_new));
end $$;

-- Lịch của một người trong một ngày. Mã bản ghi là ngày_người. slots = [{ id, task, sub, from, to }], from và to là số phút tính từ 0:00.
create or replace function private.slots_of(p_plan jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select case when jsonb_typeof(p_plan -> 'slots') = 'array' then p_plan -> 'slots' else '[]' end $$;
create or replace function private.plan_shape(p_plan jsonb, p_id text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_plan -> 'slots') = 'array' and p_plan ->> 'date' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$' and p_id = (p_plan ->> 'date') || '_' || (p_plan ->> 'memberId') and p_plan ->> 'memberId' <> '', false)
    and jsonb_array_length(private.slots_of(p_plan)) <= 60 and (select count(*) = count(distinct s ->> 'id') from jsonb_array_elements(private.slots_of(p_plan)) s)
    and not exists (select 1 from jsonb_array_elements(private.slots_of(p_plan)) s where not coalesce(
      s ->> 'id' ~ '^[A-Za-z0-9_-]{1,60}$' and s ->> 'task' ~ '^[A-Za-z0-9_-]{1,120}$' and coalesce(s ->> 'sub', '') ~ '^[A-Za-z0-9_-]{0,60}$'
      and case when jsonb_typeof(s -> 'from') = 'number' and jsonb_typeof(s -> 'to') = 'number' and s ->> 'from' ~ '^\d{1,4}$' and s ->> 'to' ~ '^\d{1,4}$' then (s ->> 'from')::int < (s ->> 'to')::int and (s ->> 'to')::int <= 1440 else false end, false))
$$;
-- Member chỉ xếp lịch của mình, với việc của mình hoặc việc có việc nhỏ giao cho mình. Khối đã có sẵn thì giữ và dời được, kể cả khi việc đó đã giao cho người khác.
create or replace function private.member_plan_ok(p_new jsonb, p_old jsonb, p_me text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_new ->> 'memberId' = p_me, false) and not exists (
    select 1 from jsonb_array_elements(private.slots_of(p_new)) s
    where not exists (select 1 from jsonb_array_elements(private.slots_of(p_old)) o where o ->> 'id' = s ->> 'id' and o ->> 'task' = s ->> 'task' and o ->> 'sub' is not distinct from s ->> 'sub')
      and not exists (select 1 from public.records t where t.coll = 'tasks' and t.id = s ->> 'task' and not t.deleted
        and (t.data ->> 'memberId' = p_me or exists (select 1 from jsonb_array_elements(private.subs_of(t.data)) x where x ->> 'memberId' = p_me))))
$$;

-- Ai cũng tự đổi được tên (name) và bộ phận (role) của chính mình, không cần duyệt. Phần còn lại của bản ghi phải giữ nguyên.
-- Quyền trong app không nằm ở đây mà ở bảng accounts, nên đổi mục này không đổi được quyền.
create or replace function private.own_profile_ok(p_new jsonb, p_old jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_new - array['name', 'role', 'updatedAt', 'updatedBy'] = p_old - array['name', 'role', 'updatedAt', 'updatedBy']
    and jsonb_typeof(p_new -> 'name') = 'string' and length(btrim(p_new ->> 'name')) between 1 and 200
    and jsonb_typeof(coalesce(p_new -> 'role', '""')) = 'string' and length(coalesce(p_new ->> 'role', '')) <= 200, false)
$$;

-- ---------- Thông báo ----------
-- Mỗi thông báo là một dòng notices của đúng một người: { id, to, kind, by, ref, at, read, ... }. ref: mã công việc, mã nhánh Library hoặc email.
-- Chỉ các hàm ở đây tạo được, nên không ai giả được thông báo. p_skip: người không cần báo, thường là chính người vừa bấm.
create or replace function private.notify(p_to text, p_kind text, p_by text, p_ref text, p_more jsonb, p_skip text[], p_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare i text := coalesce(p_id, 'n-' || replace(gen_random_uuid()::text, '-', ''));
begin
  if coalesce(p_to, '') = '' or p_to = any(p_skip) or not exists (select 1 from public.accounts where member_id = p_to and active) then return; end if;
  perform private.write_record('notices', i, p_more || jsonb_build_object('id', i, 'to', p_to, 'kind', p_kind, 'by', coalesce(p_by, ''), 'ref', p_ref, 'at', private.stamp()), null, true, false, p_by);
end $$;
create or replace function private.notify_managers(p_kind text, p_by text, p_ref text, p_more jsonb, p_skip text[])
returns void language plpgsql security definer set search_path = '' as $$
declare m text;
begin
  for m in select member_id from public.accounts where active and role <> 'member' loop perform private.notify(m, p_kind, p_by, p_ref, p_more, p_skip); end loop;
end $$;
-- Bỏ các thông báo không còn đúng: yêu cầu đã được trả lời, việc đã hết kẹt... p_unread: giữ lại thông báo đã đọc. p_ask: chỉ một loại yêu cầu.
create or replace function private.close_notices(p_ref text, p_kinds text[], p_unread boolean default false, p_ask text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.records;
begin
  for r in select * from public.records where coll = 'notices' and not deleted and data ->> 'ref' = p_ref and (p_kinds is null or data ->> 'kind' = any(p_kinds))
    and not (p_unread and data ? 'read') and (p_ask is null or data ->> 'ask' = p_ask) loop
    perform private.write_record('notices', r.id, r.data, null, true, true, '');
  end loop;
end $$;
-- Sửa nhiều lần liền nhau mà người nhận chưa đọc thì gộp thành một thông báo: giữ giá trị ban đầu và giá trị mới nhất.
create or replace function private.notify_change(p_to text, p_by text, p_ref text, p_title text, p_was jsonb, p_now jsonb, p_skip text[])
returns void language plpgsql security definer set search_path = '' as $$
declare cur public.records; w jsonb := p_was; n jsonb := p_now; k text;
begin
  select * into cur from public.records where coll = 'notices' and not deleted and data ->> 'to' = p_to and data ->> 'kind' = 'changed' and data ->> 'by' = p_by and data ->> 'ref' = p_ref and not data ? 'read' limit 1;
  if cur.id is not null then w := w || (cur.data -> 'was'); n := (cur.data -> 'now') || n; end if;
  for k in select jsonb_object_keys(n) loop if n -> k = w -> k then w := w - k; n := n - k; end if; end loop;
  if n <> '{}' then perform private.notify(p_to, 'changed', p_by, p_ref, jsonb_build_object('title', p_title, 'was', w, 'now', n), p_skip, cur.id);
  elsif cur.id is not null then perform private.write_record('notices', cur.id, cur.data, null, true, true, p_by); end if; -- đổi rồi trả lại như cũ thì không còn gì để báo
end $$;
create or replace function private.part_of(p_task jsonb, p_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_key when 'priority' then case when p_task ->> 'priority' = 'high' then 'high' else 'normal' end when 'important' then case when p_task ->> 'important' = 'high' then 'high' else 'low' end else coalesce(p_task ->> p_key, '') end
$$;
-- So công việc trước và sau khi lưu rồi báo cho đúng người. p_old để trống nếu là việc mới.
--   Người phụ trách: được giao việc, việc của mình bị đổi ngày, đổi ưu tiên, giao cho người khác, hoặc có người làm xong một việc nhỏ trong đó.
--   Supervisor và Admin: việc bị Blocked, việc vừa xong. Người có quyền duyệt: có yêu cầu mới.
create or replace function private.task_news(p_id text, p_old jsonb, p_new jsonb, p_by text, p_skip text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner text := coalesce(p_new ->> 'memberId', ''); was text := coalesce(p_old ->> 'memberId', ''); base jsonb := jsonb_build_object('title', p_new ->> 'title');
  st text := coalesce(p_new ->> 'status', ''); was_st text := coalesce(p_old ->> 'status', ''); w jsonb := '{}'; n jsonb := '{}'; k text; r record;
begin
  if owner <> was or p_old is null then
    perform private.notify(owner, 'assigned', p_by, p_id, base || jsonb_build_object('end', p_new ->> 'end'), p_skip);
    perform private.notify(was, 'taken', p_by, p_id, base || jsonb_build_object('now', owner), p_skip);
  elsif not owner = any(p_skip) then
    foreach k in array array['start', 'end', 'priority', 'important'] loop
      if private.part_of(p_new, k) <> private.part_of(p_old, k) then w := w || jsonb_build_object(k, private.part_of(p_old, k)); n := n || jsonb_build_object(k, private.part_of(p_new, k)); end if;
    end loop;
    if n <> '{}' then perform private.notify_change(owner, p_by, p_id, p_new ->> 'title', w, n, p_skip); end if;
  end if;

  if st = 'blocked' and was_st <> 'blocked' then
    perform private.notify_managers('blocked', p_by, p_id, base || jsonb_build_object('why', coalesce(p_new ->> 'blocker', ''), 'who', owner), p_skip);
  elsif st = 'blocked' and coalesce(p_new ->> 'blocker', '') <> coalesce(p_old ->> 'blocker', '') then
    -- Lý do thường được ghi ngay sau khi chuyển sang Blocked: bổ sung vào thông báo đã gửi.
    for r in select * from public.records where coll = 'notices' and not deleted and data ->> 'ref' = p_id and data ->> 'kind' = 'blocked' loop
      perform private.write_record('notices', r.id, r.data || jsonb_build_object('why', p_new ->> 'blocker'), null, true, false, p_by);
    end loop;
  elsif was_st = 'blocked' and st <> 'blocked' then perform private.close_notices(p_id, '{blocked}', true); end if;
  if st = 'done' and was_st <> 'done' then perform private.notify_managers('done', p_by, p_id, base || jsonb_build_object('who', owner), p_skip);
  elsif was_st = 'done' and st <> 'done' then perform private.close_notices(p_id, '{done}', true); end if;
  if st = 'done' or p_new ->> 'end' is distinct from p_old ->> 'end' then perform private.close_notices(p_id, '{late}', true); end if;

  -- Việc nhỏ: người vừa được giao, rồi người phụ trách khi có việc nhỏ vừa xong. Mỗi người một thông báo, dù có nhiều việc nhỏ.
  for r in select x.value ->> 'memberId' as who, count(*) as k, (array_agg(x.value order by x.ordinality))[1] as sub
    from jsonb_array_elements(private.subs_of(p_new)) with ordinality x left join jsonb_array_elements(private.subs_of(p_old)) y on y.value ->> 'id' = x.value ->> 'id'
    where coalesce(x.value ->> 'memberId', '') not in ('', owner) and x.value ->> 'done' is distinct from 'true' and x.value ->> 'memberId' is distinct from y.value ->> 'memberId' group by 1 loop
    perform private.notify(r.who, 'sub', p_by, p_id, base || jsonb_build_object('sub', r.sub ->> 'title', 'n', r.k, 'end', coalesce(nullif(r.sub ->> 'end', ''), p_new ->> 'end')), p_skip);
  end loop;
  if p_old is not null then
    select count(*) as k, (array_agg(x.value ->> 'title' order by x.ordinality))[1] as title into r
      from jsonb_array_elements(private.subs_of(p_new)) with ordinality x left join jsonb_array_elements(private.subs_of(p_old)) y on y.value ->> 'id' = x.value ->> 'id'
      where x.value ->> 'done' = 'true' and y.value ->> 'done' is distinct from 'true';
    if r.k > 0 then perform private.notify(owner, 'subdone', p_by, p_id, base || jsonb_build_object('sub', r.title, 'n', r.k), p_skip); end if;
  end if;

  -- Yêu cầu: bỏ thông báo của yêu cầu đã trả lời, đã rút hoặc đã thay, rồi báo yêu cầu mới.
  for r in select o.key from jsonb_each(private.asks_of(p_old)) o where private.asks_of(p_new) -> o.key is distinct from o.value loop perform private.close_notices(p_id, '{ask}', false, r.key); end loop;
  for r in select a.key, a.value from jsonb_each(private.asks_of(p_new)) a where a.value is distinct from private.asks_of(p_old) -> a.key loop
    n := base || jsonb_build_object('ask', r.key, 'askAt', r.value ->> 'at');
    perform private.notify_managers('ask', r.value ->> 'by', p_id, n, p_skip);
    if not exists (select 1 from public.accounts where member_id = r.value ->> 'to' and role <> 'member') then perform private.notify(r.value ->> 'to', 'ask', r.value ->> 'by', p_id, n, p_skip); end if;
  end loop;
end $$;
-- Việc bị xóa: mọi thông báo cũ về nó không còn mở được nữa, thay bằng một thông báo cho người phụ trách và người đang giữ việc nhỏ.
create or replace function private.task_gone(p_id text, p_task jsonb, p_by text, p_skip text[])
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform private.close_notices(p_id, null);
  perform private.notify(p_task ->> 'memberId', 'deleted', p_by, p_id, jsonb_build_object('title', p_task ->> 'title'), p_skip);
  for r in select s ->> 'memberId' as who, min(s ->> 'title') as title from jsonb_array_elements(private.subs_of(p_task)) s
    where coalesce(s ->> 'memberId', '') not in ('', coalesce(p_task ->> 'memberId', '')) and s ->> 'done' is distinct from 'true' group by 1 loop
    perform private.notify(r.who, 'deleted', p_by, p_id, jsonb_build_object('title', p_task ->> 'title', 'sub', r.title), p_skip);
  end loop;
end $$;

-- ---------- Library ----------
-- Mỗi nhánh là một dòng: { id, parent, name, note, links, by }. parent để trống nếu là nhánh gốc.
-- Member chỉ đề xuất, nằm ở ask: { kind, by, at }. add: nhánh mới, chờ duyệt mới hiện cho mọi người; edit: phần muốn đổi nằm trong set; remove: xin xóa.
-- Mỗi nhánh chỉ có một đề xuất. Admin và Supervisor sửa thẳng.
create or replace function private.lib_shape(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(length(btrim(p ->> 'name')) between 1 and 200 and length(coalesce(p ->> 'note', '')) <= 2000 and jsonb_typeof(p -> 'parent') = 'string'
    and case when jsonb_typeof(coalesce(p -> 'links', '[]')) = 'array' then (select count(*) <= 30 and coalesce(bool_and(jsonb_typeof(l) = 'string' and l #>> '{}' ~ '^https?://' and length(l #>> '{}') <= 4000), true) from jsonb_array_elements(coalesce(p -> 'links', '[]')) l) else false end, false)
$$;
-- Chỗ đặt nhánh: phải còn đó, không nằm trong chính nhánh của mình, không quá 20 tầng. p_me: người được đặt dưới nhánh mới của chính họ còn đang chờ duyệt.
create or replace function private.lib_parent_ok(p_id text, p_parent text, p_me text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare cur public.records; at text := p_parent;
begin
  for i in 1..20 loop
    if at = '' then return true; end if;
    select * into cur from public.records where coll = 'library' and id = at and not deleted;
    if cur.id is null or at = p_id or (cur.data -> 'ask' ->> 'kind' = 'add' and cur.data -> 'ask' ->> 'by' is distinct from p_me) then return false; end if;
    at := coalesce(cur.data ->> 'parent', '');
  end loop;
  return false;
end $$;
create or replace function private.member_lib_ok(p_new jsonb, p_id text, p_me text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare cur public.records; a jsonb := p_new -> 'ask'; s jsonb := p_new -> 'ask' -> 'set'; free text[] := array['ask', 'by', 'updatedAt', 'updatedBy'];
begin
  select * into cur from public.records where coll = 'library' and id = p_id;
  if cur.id is not null and (cur.deleted or (cur.data ? 'ask' and cur.data -> 'ask' ->> 'by' is distinct from p_me)) then return false; end if; -- đã xóa, hoặc đang có đề xuất của người khác
  if p_new ? 'ask' and (jsonb_typeof(a) <> 'object' or a ->> 'by' is distinct from p_me or coalesce(a ->> 'at', '') = '') then return false; end if;
  -- Nhánh mới, hoặc sửa nhánh mới của mình khi còn chờ duyệt.
  if cur.id is null or cur.data -> 'ask' ->> 'kind' = 'add' then return coalesce(a ->> 'kind' = 'add', false) and not p_new ? 'approvedBy'; end if;
  if cur.data - free is distinct from p_new - free then return false; end if;
  return case when a is null or a ->> 'kind' = 'remove' then true
    when a ->> 'kind' = 'edit' and jsonb_typeof(s) = 'object' then s <> '{}' and s - array['name', 'note', 'links', 'parent'] = '{}' and private.lib_shape(cur.data || s) and (not s ? 'parent' or private.lib_parent_ok(p_id, s ->> 'parent', null))
    else false end;
end $$;
-- Xóa một nhánh và mọi nhánh nằm dưới nó.
create or replace function private.drop_branch(p_id text, p_by text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.records; v bigint; top bigint;
begin
  for r in with recursive b as (select p_id as id, 0 as depth union all select x.id, b.depth + 1 from public.records x join b on x.data ->> 'parent' = b.id where x.coll = 'library' and not x.deleted and b.depth < 40)
    select x.* from public.records x where x.coll = 'library' and not x.deleted and x.id in (select b.id from b) loop
    v := private.write_record('library', r.id, r.data, null, true, true, p_by); if r.id = p_id then top := v; end if;
  end loop;
  return top;
end $$;
-- Mỗi người gửi chỉ chiếm một dòng thông báo của mỗi người duyệt, dù gửi nhiều nhánh. Hết đề xuất chờ duyệt thì bỏ dòng đó.
create or replace function private.lib_tidy() returns void
language plpgsql security definer set search_path = '' as $$
declare r public.records;
begin
  for r in select n.* from public.records n where n.coll = 'notices' and not n.deleted and n.data ->> 'kind' = 'lib-ask'
    and not exists (select 1 from public.records l where l.coll = 'library' and not l.deleted and l.data -> 'ask' ->> 'by' = n.data ->> 'by') loop
    perform private.write_record('notices', r.id, r.data, null, true, true, '');
  end loop;
end $$;
create or replace function private.lib_news(p_old jsonb, p_new jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare m text; who text := p_new -> 'ask' ->> 'by';
begin
  if p_new -> 'ask' is not distinct from p_old -> 'ask' then return; end if;
  if who is not null then
    for m in select member_id from public.accounts where active and role <> 'member' loop
      perform private.notify(m, 'lib-ask', who, p_new ->> 'id', jsonb_build_object('title', p_new ->> 'name'), array[who], 'n-' || md5('lib' || who || m));
    end loop;
  end if;
  perform private.lib_tidy();
end $$;

-- ---------- Các hàm app gọi để ghi ----------
create or replace function public.save_record(p_coll text, p_id text, p_data jsonb, p_version bigint default null, p_force boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records; old jsonb; d jsonb := p_data; ok boolean; v bigint;
begin
  -- Ghi lần lượt từng người, nhờ vậy version luôn tăng đúng thứ tự lưu và không ai tải thiếu thay đổi.
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  if p_coll = 'notices' then raise exception 'Your access level does not allow this change.' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or p_data ->> 'id' is distinct from p_id then
    raise exception 'The record is not valid.' using errcode = '22023';
  end if;
  if length(p_data::text) > 60000 then
    raise exception 'This item is too large. Attach files as links.' using errcode = '22023';
  end if;
  select * into cur from public.records where coll = p_coll and id = p_id;
  if cur.deleted is false then old := cur.data; end if;
  -- Có người vừa sửa thì báo xung đột trước, để không bị hiểu nhầm là thiếu quyền.
  if not p_force and (case when cur.deleted is false then cur.version end) is distinct from p_version then raise exception 'conflict' using errcode = 'PT409'; end if;

  if me.role = 'member' then
    ok := case p_coll
      when 'tasks' then private.member_task_ok(p_data, p_id, me.member_id)
      when 'library' then private.member_lib_ok(p_data, p_id, me.member_id)
      when 'plans' then private.member_plan_ok(p_data, old, me.member_id)
      when 'members' then coalesce(p_id = me.member_id, false) and private.own_profile_ok(p_data, old)
      -- Báo cáo ngày của mình, cho công việc của mình.
      when 'updates' then coalesce(p_data ->> 'memberId' = me.member_id, false)
        and (old is null or coalesce(old ->> 'memberId' = me.member_id, false))
        and exists (select 1 from public.records t where t.coll = 'tasks' and t.id = p_data ->> 'taskId' and not t.deleted and t.data ->> 'memberId' = me.member_id)
      else false end;
    if not ok then raise exception 'Your access level does not allow this change.' using errcode = '42501'; end if;
  end if;
  if p_coll = 'plans' and not private.plan_shape(p_data, p_id) then raise exception 'The times of this day are not valid.' using errcode = '22023'; end if;
  if p_coll = 'library' then
    if me.role <> 'member' and p_data -> 'ask' is distinct from old -> 'ask' then raise exception 'Approve or decline this request first.' using errcode = '22023'; end if;
    if not private.lib_shape(p_data) then raise exception 'Enter a name of up to 200 characters. Links must start with https:// or http://' using errcode = '22023'; end if;
    if not private.lib_parent_ok(p_id, p_data ->> 'parent', case when p_data -> 'ask' ->> 'kind' = 'add' then p_data -> 'ask' ->> 'by' end) then raise exception 'This place in the Library is not available. Choose another one.' using errcode = '22023'; end if;
    d := d || jsonb_build_object('by', coalesce(old ->> 'by', me.member_id));
  end if;

  v := private.write_record(p_coll, p_id, d || jsonb_build_object('updatedBy', me.member_id), p_version, p_force, false, me.member_id);
  if p_coll = 'tasks' then perform private.task_news(p_id, old, d, me.member_id, array[me.member_id]);
  elsif p_coll = 'library' then perform private.lib_news(old, d); end if;
  return v;
end $$;

create or replace function public.remove_record(p_coll text, p_id text, p_version bigint default null, p_force boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records; v bigint;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null or me.role = 'member' or p_coll = 'notices' then raise exception 'Your access level does not allow deleting.' using errcode = '42501'; end if;
  select * into cur from public.records where coll = p_coll and id = p_id and not deleted;
  if not found then return null; end if;
  if p_coll = 'members' and exists (select 1 from public.accounts where member_id = p_id) then
    raise exception 'This person has a sign-in account. An admin must remove the account first.' using errcode = '22023';
  end if;
  v := private.write_record(p_coll, p_id, cur.data, p_version, p_force, true, me.member_id);
  if p_coll = 'tasks' then perform private.task_gone(p_id, cur.data, me.member_id, array[me.member_id]);
  elsif p_coll = 'library' then -- cả nhánh con
    for cur in select * from public.records where coll = 'library' and not deleted and data ->> 'parent' = p_id loop perform private.drop_branch(cur.id, me.member_id); end loop;
    perform private.lib_tidy();
  end if;
  return v;
end $$;

-- Trả lời một yêu cầu chờ duyệt. Admin và Supervisor duyệt được mọi loại; người được giao tự nhận hoặc từ chối việc giao cho mình.
-- p_at: thời điểm gửi của yêu cầu mà người duyệt đang nhìn thấy, để không duyệt nhầm một yêu cầu vừa bị thay.
create or replace function public.decide_request(p_id text, p_kind text, p_ok boolean, p_at text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records; ask jsonb; sub jsonb; d jsonb; v bigint; asker text; give boolean := p_kind = 'assign' or p_kind like 'sub\_%';
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  select * into cur from public.records where coll = 'tasks' and id = p_id and not deleted;
  ask := cur.data -> 'asks' -> p_kind; asker := ask ->> 'by';
  if ask is null or ask ->> 'at' is distinct from p_at then
    raise exception 'This request was changed, answered or withdrawn. The latest version has been loaded.' using errcode = '22023';
  end if;
  if me.role = 'member' and not coalesce(give and ask ->> 'to' = me.member_id, false) then
    raise exception 'Your access level does not allow approving this.' using errcode = '42501';
  end if;
  select s into sub from jsonb_array_elements(private.subs_of(cur.data)) s where 'sub_' || (s ->> 'id') = p_kind;
  if p_ok and p_kind = 'remove' then
    v := private.write_record('tasks', p_id, cur.data, cur.version, false, true, me.member_id);
    perform private.task_gone(p_id, cur.data, me.member_id, array[me.member_id, asker]);
  else
    d := cur.data || jsonb_build_object('asks', (cur.data -> 'asks') - p_kind, 'updatedBy', me.member_id, 'updatedAt', private.stamp(),
      'answer', jsonb_build_object('kind', p_kind, 'ok', coalesce(p_ok, false), 'by', me.member_id, 'to', asker, 'at', private.stamp()));
    if p_ok and p_kind = 'dates' then
      if not private.is_range(ask) then raise exception 'The requested dates are not valid.' using errcode = '22023'; end if;
      d := d || jsonb_build_object('start', ask ->> 'start', 'end', ask ->> 'end');
    elsif p_ok and give then
      if not private.is_member(ask ->> 'to') then raise exception 'This person is no longer in the project.' using errcode = '22023'; end if;
      if p_kind = 'assign' then d := d || jsonb_build_object('memberId', ask ->> 'to');
      elsif sub is null then raise exception 'This sub task was removed.' using errcode = '22023';
      else d := d || jsonb_build_object('subs', (select jsonb_agg(case when x.value = sub then sub || jsonb_build_object('memberId', ask ->> 'to') else x.value end order by x.ordinality) from jsonb_array_elements(cur.data -> 'subs') with ordinality x)); end if;
    end if;
    v := private.write_record('tasks', p_id, d, cur.version, false, false, me.member_id);
    perform private.task_news(p_id, cur.data, d, case when give then asker else me.member_id end, array[me.member_id, asker]);
  end if;
  perform private.notify(asker, 'answer', me.member_id, p_id, jsonb_build_object('title', cur.data ->> 'title', 'ask', p_kind, 'ok', coalesce(p_ok, false), 'now', ask - array['by', 'at', 'why']) || case when sub is null then '{}' else jsonb_build_object('sub', sub ->> 'title') end, array[me.member_id]);
  return v;
end $$;

-- Đánh dấu một việc nhỏ đã xong hoặc chưa xong. Người giữ việc nhỏ làm được dù công việc là của người khác.
-- Ghi riêng từng việc nhỏ, nên hai người cùng đánh dấu một lúc không đè lên nhau. % của công việc là tỉ lệ việc nhỏ đã xong.
create or replace function public.tick_sub(p_id text, p_sub text, p_done boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records; s jsonb; list jsonb; d jsonb; k int; n int; st text; v bigint;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  select * into cur from public.records where coll = 'tasks' and id = p_id and not deleted;
  select x into s from jsonb_array_elements(private.subs_of(cur.data)) x where x ->> 'id' = p_sub;
  if s is null then raise exception 'This sub task was removed.' using errcode = '22023'; end if;
  if me.role = 'member' and cur.data ->> 'memberId' is distinct from me.member_id and s ->> 'memberId' is distinct from me.member_id then
    raise exception 'Your access level does not allow this change.' using errcode = '42501';
  end if;
  if (s ->> 'done')::boolean is not distinct from coalesce(p_done, false) then return cur.version; end if;
  s := s - array['doneBy', 'doneAt'] || jsonb_build_object('done', coalesce(p_done, false)) || case when p_done then jsonb_build_object('doneBy', me.member_id, 'doneAt', private.stamp()) else '{}' end;
  select jsonb_agg(case when x.value ->> 'id' = p_sub then s else x.value end order by x.ordinality), count(*) into list, n from jsonb_array_elements(cur.data -> 'subs') with ordinality x;
  select count(*) into k from jsonb_array_elements(list) x where x ->> 'done' = 'true';
  st := cur.data ->> 'status'; st := case when k = n then 'done' when st = 'blocked' then st when k > 0 or st is distinct from 'todo' then 'doing' else 'todo' end;
  d := cur.data || jsonb_build_object('subs', list, 'progress', round(100.0 * k / n), 'status', st, 'updatedBy', me.member_id, 'updatedAt', private.stamp())
    || case when st <> 'blocked' and coalesce(cur.data ->> 'blocker', '') <> '' then '{"blocker": ""}'::jsonb else '{}' end;
  v := private.write_record('tasks', p_id, d, cur.version, false, false, me.member_id);
  perform private.task_news(p_id, cur.data, d, me.member_id, array[me.member_id]);
  return v;
end $$;

-- Tạo việc của lần kế tiếp. Ai mở app trước trong ngày thì máy người đó gọi hàm này, gọi trùng cũng chỉ ra một việc vì mã việc tính từ ngày.
-- Ngày do app tính (js/repeat.js) vì lịch nghỉ lễ nằm ở app. Hàm chỉ nhận ngày sau lần trước và không quá hôm nay, nên không tạo trước được.
-- Không gửi thông báo giao việc, để người làm việc hàng ngày không bị báo mỗi sáng.
create or replace function public.repeat_task(p_id text, p_day text, p_start text, p_end text, p_today text)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records; next_id text; gap int; d jsonb;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  if coalesce(p_today, '') !~ '^\d{4}-\d{2}-\d{2}$' or abs(p_today::date - now()::date) > 1 then raise exception 'Check the date on this computer.' using errcode = '22023'; end if;
  select * into cur from public.records where coll = 'tasks' and id = p_id and not deleted;
  if jsonb_typeof(cur.data -> 'repeat') is distinct from 'object' or coalesce(cur.data ->> 'series', '') = '' then return; end if; -- máy khác vừa tạo, hoặc vừa có người dừng lặp
  if not private.is_range(jsonb_build_object('start', p_start, 'end', p_end)) or coalesce(p_day, '') !~ '^\d{4}-\d{2}-\d{2}$' or p_day > p_start or p_start > p_today
    or p_day <= coalesce(cur.data -> 'repeat' ->> 'day', '') or p_start <= cur.data ->> 'start' or p_end::date - p_start::date > 100 then raise exception 'The dates of the next task are not valid.' using errcode = '22023'; end if;
  next_id := (cur.data ->> 'series') || '-' || replace(p_day, '-', '');
  if exists (select 1 from public.records where coll = 'tasks' and id = next_id and not deleted) then return; end if;
  gap := p_start::date - (cur.data ->> 'start')::date;
  d := cur.data - array['asks', 'answer', 'blocker'] || jsonb_build_object('id', next_id, 'start', p_start, 'end', p_end, 'status', 'todo', 'progress', 0,
    'memberId', case when private.is_member(cur.data ->> 'memberId') then cur.data ->> 'memberId' else '' end, 'repeat', (cur.data -> 'repeat') || jsonb_build_object('day', p_day), 'updatedAt', private.stamp(), 'updatedBy', '');
  if d ? 'subs' then
    d := d || jsonb_build_object('subs', (select coalesce(jsonb_agg(s - array['doneBy', 'doneAt'] || jsonb_build_object('done', false, 'memberId', case when private.is_member(s ->> 'memberId') then s ->> 'memberId' else '' end,
      'end', case when coalesce(s ->> 'end', '') = '' then '' else to_char((s ->> 'end')::date + gap, 'YYYY-MM-DD') end) order by at), '[]') from jsonb_array_elements(private.subs_of(d)) with ordinality x(s, at)));
  end if;
  perform private.write_record('tasks', next_id, d, null, true, false, me.member_id);
  perform private.write_record('tasks', p_id, cur.data - 'repeat', null, true, false, cur.updated_by);
end $$;

-- Gộp hoặc đổi tên thẻ trên mọi công việc cùng lúc. p_from: mọi cách viết của các thẻ được chọn. p_to: tên còn lại, để trống là bỏ thẻ. Trả về số việc đã đổi.
-- Giữ nguyên updatedAt của công việc, vì tab Report dùng mốc đó để vẽ tiến độ.
create or replace function public.merge_tags(p_from text[], p_to text)
returns int language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r public.records; keep text := btrim(coalesce(p_to, '')); n int := 0;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null or me.role = 'member' then raise exception 'Your access level does not allow this change.' using errcode = '42501'; end if;
  if length(keep) > 40 or coalesce(cardinality(p_from), 0) not between 1 and 500 then raise exception 'A tag can have up to 40 characters.' using errcode = '22023'; end if;
  for r in select * from public.records where coll = 'tasks' and not deleted and jsonb_typeof(data -> 'tags') = 'array' and data -> 'tags' ?| p_from order by version loop
    perform private.write_record('tasks', r.id, r.data || jsonb_build_object('tags', (select coalesce(jsonb_agg(y.t order by y.at), '[]')
      from (select x.t, min(x.at) as at from (select case when e.t = any(p_from) then keep else e.t end as t, e.at from jsonb_array_elements_text(r.data -> 'tags') with ordinality e(t, at)) x where x.t <> '' group by x.t) y)), null, true, false, me.member_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Trả lời đề xuất trong Library. p_items: [{ id, at }], đúng những gì người duyệt đang nhìn thấy, nhánh trên đứng trước nhánh dưới.
-- Người gửi chỉ rút được đề xuất của mình (p_ok = false). Từ chối một nhánh mới thì các nhánh mới nằm dưới nó cũng mất theo.
create or replace function public.decide_library(p_items jsonb, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records; ask jsonb; d jsonb; i record; told jsonb := '{}'; t jsonb; who text;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then raise exception 'The request is not valid.' using errcode = '22023'; end if;
  for i in select x ->> 'id' as id, x ->> 'at' as at from jsonb_array_elements(p_items) x loop
    select * into cur from public.records where coll = 'library' and id = i.id and not deleted;
    ask := cur.data -> 'ask'; who := ask ->> 'by';
    if ask is null or ask ->> 'at' is distinct from i.at then raise exception 'This request was changed, answered or withdrawn. The latest version has been loaded.' using errcode = '22023'; end if;
    if me.role = 'member' and (p_ok or who is distinct from me.member_id) then raise exception 'Your access level does not allow approving this.' using errcode = '42501'; end if;
    if ask ->> 'kind' = 'remove' and p_ok or ask ->> 'kind' = 'add' and not coalesce(p_ok, false) then perform private.drop_branch(i.id, me.member_id);
    else
      d := cur.data - 'ask';
      if p_ok then
        d := d || case when ask ->> 'kind' = 'edit' then ask -> 'set' else '{}' end || jsonb_build_object('updatedBy', who, 'updatedAt', private.stamp(), 'approvedBy', me.member_id);
        if not private.lib_shape(d) or not private.lib_parent_ok(i.id, d ->> 'parent', null) then raise exception 'The box above “%” is not in the Library. Approve that one first, or decline this one.', d ->> 'name' using errcode = '22023'; end if;
      end if;
      perform private.write_record('library', i.id, d, null, true, false, me.member_id);
    end if;
    t := coalesce(told -> who, jsonb_build_object('title', cur.data ->> 'name', 'ask', ask ->> 'kind', 'ref', i.id, 'n', 0));
    told := told || jsonb_build_object(who, t || jsonb_build_object('n', (t ->> 'n')::int + 1));
  end loop;
  perform private.lib_tidy();
  for who, t in select key, value from jsonb_each(told) loop
    perform private.notify(who, 'lib-answer', me.member_id, t ->> 'ref', t - 'ref' || jsonb_build_object('ok', coalesce(p_ok, false)), array[me.member_id]);
  end loop;
end $$;

-- Đánh dấu đã đọc, chỉ với thông báo của mình.
create or replace function public.read_notices(p_ids text[])
returns void language plpgsql security definer set search_path = '' as $$
declare me public.accounts; r public.records;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  for r in select * from public.records where coll = 'notices' and id = any(p_ids) and not deleted and data ->> 'to' = me.member_id and not data ? 'read' order by version loop
    perform private.write_record('notices', r.id, r.data || jsonb_build_object('read', private.stamp()), null, true, false, me.member_id);
  end loop;
end $$;
-- App của Supervisor và Admin gọi mỗi ngày một lần: báo việc vừa quá hạn (mỗi việc, mỗi hạn chỉ báo một lần) và dọn thông báo cũ.
-- p_today: ngày hôm nay theo máy người dùng, vì máy chủ chạy giờ UTC.
create or replace function public.daily_check(p_today text)
returns void language plpgsql security definer set search_path = '' as $$
declare t record; m text; i text;
begin
  perform pg_advisory_xact_lock(7270001);
  if coalesce(private.my_role(), 'member') = 'member' then return; end if;
  if coalesce(p_today, '') !~ '^\d{4}-\d{2}-\d{2}$' or abs(p_today::date - now()::date) > 1 then raise exception 'Check the date on this computer.' using errcode = '22023'; end if;
  delete from public.records where coll = 'notices' and (updated_at < now() - interval '45 days' or updated_at < now() - interval '14 days' and (deleted or data ? 'read'));
  for t in select id, data from public.records where coll = 'tasks' and not deleted and data ->> 'status' is distinct from 'done' and private.is_range(data)
    and data ->> 'end' < p_today and data ->> 'end' >= to_char(p_today::date - 14, 'YYYY-MM-DD') loop
    for m in select member_id from public.accounts where active and role <> 'member' loop
      i := 'n-' || md5('late' || t.id || (t.data ->> 'end') || m);
      if not exists (select 1 from public.records where coll = 'notices' and id = i) then
        perform private.notify(m, 'late', '', t.id, jsonb_build_object('title', t.data ->> 'title', 'who', coalesce(t.data ->> 'memberId', ''), 'end', t.data ->> 'end'), '{}', i);
      end if;
    end loop;
  end loop;
end $$;

-- ---------- Tài khoản ----------
create or replace function private.put_account(p_email text, p_name text, p_title text default '', p_role text default 'member', p_active boolean default true, p_member_id text default null, p_by text default 'setup')
returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(p_email)); cur public.accounts; m text; old jsonb;
begin
  if coalesce(btrim(p_name), '') = '' then raise exception 'Enter a name.' using errcode = '22023'; end if;
  select * into cur from public.accounts where email = e;
  -- Người mới, hoặc đang chờ duyệt, có thể gắn vào một người đã có sẵn trong Members.
  m := coalesce(case when cur.pending is false then cur.member_id end, nullif(p_member_id, ''), cur.member_id, 'm-' || substr(md5(e || clock_timestamp()::text), 1, 12));
  insert into public.accounts (email, name, role, active, member_id, user_id)
  values (e, btrim(p_name), p_role, p_active, m, (select id from auth.users where lower(email) = e limit 1))
  on conflict (email) do update set name = excluded.name, role = excluded.role, active = excluded.active, member_id = excluded.member_id,
    pending = public.accounts.pending and not excluded.active, user_id = coalesce(public.accounts.user_id, excluded.user_id);
  -- Mỗi tài khoản gắn với một người trong danh sách Members để giao việc.
  select data into old from public.records where coll = 'members' and id = m;
  if p_active then perform private.close_notices(e, '{account}'); end if;
  if old is null and not p_active then return; end if; -- chưa duyệt thì chưa hiện tên để giao việc
  perform private.write_record('members', m, coalesce(old, '{}') || jsonb_build_object('id', m, 'name', btrim(p_name), 'role', coalesce(btrim(p_title), '')), null, true, false, p_by);
end $$;

create or replace function public.save_account(p_email text, p_name text, p_title text, p_role text, p_active boolean, p_member_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is distinct from 'admin' then raise exception 'Only an admin can manage accounts.' using errcode = '42501'; end if;
  -- Admin không tự hạ quyền hay tự khóa mình, nên app luôn còn ít nhất một admin.
  if lower(btrim(p_email)) = me.email and (p_role is distinct from 'admin' or p_active is not true) then
    raise exception 'You cannot remove your own admin access. Ask another admin.' using errcode = '22023';
  end if;
  perform private.put_account(p_email, p_name, p_title, p_role, p_active, p_member_id, me.member_id);
end $$;

create or replace function public.remove_account(p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.accounts;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is distinct from 'admin' then raise exception 'Only an admin can manage accounts.' using errcode = '42501'; end if;
  if lower(btrim(p_email)) = me.email then raise exception 'You cannot remove your own account. Ask another admin.' using errcode = '22023'; end if;
  delete from public.accounts where email = lower(btrim(p_email));
  perform private.close_notices(lower(btrim(p_email)), '{account}');
end $$;

drop function if exists public.list_accounts();
create function public.list_accounts()
returns table (email text, name text, role text, active boolean, pending boolean, member_id text, joined boolean)
language plpgsql stable security definer set search_path = '' as $$
declare me public.accounts := private.me();
begin
  if me.role is distinct from 'admin' then raise exception 'Only an admin can manage accounts.' using errcode = '42501'; end if;
  return query select a.email, a.name, a.role, a.active, a.pending, a.member_id, u.last_sign_in_at is not null
    from public.accounts a left join auth.users u on u.id = a.user_id order by a.pending desc, a.email;
end $$;

create or replace function public.set_auto_approve(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then raise exception 'Only an admin can manage accounts.' using errcode = '42501'; end if;
  update private.options set auto_approve = coalesce(p_on, false) where one;
end $$;

-- schema: số phiên bản của file này, để app nhắc admin khi quên chạy bản mới.
-- Người chưa được duyệt hoặc bị khóa chỉ biết trạng thái của mình, không nhận thêm gì.
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when a.active then jsonb_build_object('email', a.email, 'role', a.role, 'memberId', a.member_id, 'schema', 7)
      || case when a.role = 'admin' then jsonb_build_object('autoApprove', (select o.auto_approve from private.options o)) else '{}' end
    else jsonb_build_object('blocked', case when a.pending then 'pending' else 'off' end) end
  from private.my_row() a where a.email is not null
$$;

-- ---------- Đăng ký ----------
-- Chạy khi một người xác nhận xong email lần đầu. Email chưa xác nhận thì không vào danh sách.
-- Người admin đã thêm sẵn thì vào được ngay. Người khác chờ duyệt, trừ khi admin bật auto_approve.
create or replace function private.link_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e text := lower(new.email); n text := coalesce(nullif(btrim(left(new.raw_user_meta_data ->> 'name', 80)), ''), split_part(lower(new.email), '@', 1)); m text;
begin
  perform pg_advisory_xact_lock(7270001);
  if e is null or exists (select 1 from public.accounts where user_id = new.id) then return null; end if;
  update public.accounts set user_id = new.id where email = e;
  if found then return null; end if;
  if (select auto_approve from private.options) then
    perform private.put_account(e, n, '', 'member', true, null, 'signup');
  else
    insert into public.accounts (email, name, role, active, pending, member_id, user_id)
    values (e, n, 'member', false, true, 'm-' || substr(md5(e || clock_timestamp()::text), 1, 12), new.id);
    for m in select member_id from public.accounts where active and role = 'admin' loop perform private.notify(m, 'account', '', e, jsonb_build_object('title', n), '{}'); end loop;
  end if;
  return null;
end $$;
create or replace trigger pm_link_new_user after insert or update of email_confirmed_at on auth.users
  for each row when (new.email_confirmed_at is not null) execute function private.link_new_user();
-- Bản cũ chỉ cho người trong danh sách đăng ký. Xóa hàm này thì trigger chặn đi kèm cũng mất.
drop function if exists private.check_new_user() cascade;

-- ---------- Ai được gọi hàm nào ----------
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on schema private from public, anon;
revoke all on private.options from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.my_role(), private.my_member() to authenticated;
revoke all on function public.save_record(text, text, jsonb, bigint, boolean), public.remove_record(text, text, bigint, boolean), public.decide_request(text, text, boolean, text),
  public.save_account(text, text, text, text, boolean, text), public.remove_account(text), public.list_accounts(), public.set_auto_approve(boolean), public.my_account(),
  public.tick_sub(text, text, boolean), public.decide_library(jsonb, boolean), public.read_notices(text[]), public.daily_check(text),
  public.repeat_task(text, text, text, text, text), public.merge_tags(text[], text) from public, anon;
grant execute on function public.save_record(text, text, jsonb, bigint, boolean), public.remove_record(text, text, bigint, boolean), public.decide_request(text, text, boolean, text),
  public.save_account(text, text, text, text, boolean, text), public.remove_account(text), public.list_accounts(), public.set_auto_approve(boolean), public.my_account(),
  public.tick_sub(text, text, boolean), public.decide_library(jsonb, boolean), public.read_notices(text[]), public.daily_check(text),
  public.repeat_task(text, text, text, text, text), public.merge_tags(text[], text) to authenticated;

notify pgrst, 'reload schema';
