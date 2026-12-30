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
  coll       text not null check (coll in ('settings', 'members', 'tasks', 'updates')),
  id         text not null check (id ~ '^[A-Za-z0-9_-]{1,120}$'),
  data       jsonb not null,
  version    bigint not null,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (coll, id)
);
create unique index if not exists records_version_idx on public.records (version);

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

-- ---------- Quyền đọc ----------
alter table public.accounts enable row level security;
alter table public.records enable row level security;
drop policy if exists "Team reads records" on public.records;
create policy "Team reads records" on public.records for select to authenticated
  using ((select private.my_role()) is not null);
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

-- Các phần member được sửa trong công việc của mình. Tên việc, người phụ trách và ngày do supervisor quyết định.
create or replace function private.locked_part(p_task jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select p_task - array['progress', 'status', 'note', 'links', 'updatedAt', 'updatedBy'] $$;

create or replace function public.save_record(p_coll text, p_id text, p_data jsonb, p_version bigint default null, p_force boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me public.accounts; old jsonb; ok boolean;
begin
  -- Ghi lần lượt từng người, nhờ vậy version luôn tăng đúng thứ tự lưu và không ai tải thiếu thay đổi.
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null then raise exception 'Your account has no access.' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or p_data ->> 'id' is distinct from p_id then
    raise exception 'The record is not valid.' using errcode = '22023';
  end if;
  if length(p_data::text) > 60000 then
    raise exception 'This item is too large. Attach files as links.' using errcode = '22023';
  end if;

  if me.role = 'member' then
    select data into old from public.records where coll = p_coll and id = p_id and not deleted;
    ok := case p_coll
      -- Công việc của mình, và chỉ các phần được phép.
      when 'tasks' then coalesce(old ->> 'memberId' = me.member_id and private.locked_part(old) = private.locked_part(p_data), false)
      -- Báo cáo ngày của mình, cho công việc của mình.
      when 'updates' then coalesce(p_data ->> 'memberId' = me.member_id, false)
        and (old is null or coalesce(old ->> 'memberId' = me.member_id, false))
        and exists (select 1 from public.records t where t.coll = 'tasks' and t.id = p_data ->> 'taskId' and not t.deleted and t.data ->> 'memberId' = me.member_id)
      else false end;
    if not ok then raise exception 'Your access level does not allow this change.' using errcode = '42501'; end if;
  end if;
  return private.write_record(p_coll, p_id, p_data || jsonb_build_object('updatedBy', me.member_id), p_version, p_force, false, me.member_id);
end $$;

create or replace function public.remove_record(p_coll text, p_id text, p_version bigint default null, p_force boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare me public.accounts; cur public.records;
begin
  perform pg_advisory_xact_lock(7270001);
  me := private.me();
  if me.role is null or me.role = 'member' then raise exception 'Your access level does not allow deleting.' using errcode = '42501'; end if;
  select * into cur from public.records where coll = p_coll and id = p_id and not deleted;
  if not found then return null; end if;
  if p_coll = 'members' and exists (select 1 from public.accounts where member_id = p_id) then
    raise exception 'This person has a sign-in account. An admin must remove the account first.' using errcode = '22023';
  end if;
  return private.write_record(p_coll, p_id, cur.data, p_version, p_force, true, me.member_id);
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

-- Người chưa được duyệt hoặc bị khóa chỉ biết trạng thái của mình, không nhận thêm gì.
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when a.active then jsonb_build_object('email', a.email, 'role', a.role, 'memberId', a.member_id)
      || case when a.role = 'admin' then jsonb_build_object('autoApprove', (select o.auto_approve from private.options o)) else '{}' end
    else jsonb_build_object('blocked', case when a.pending then 'pending' else 'off' end) end
  from private.my_row() a where a.email is not null
$$;

-- ---------- Đăng ký ----------
-- Chạy khi một người xác nhận xong email lần đầu. Email chưa xác nhận thì không vào danh sách.
-- Người admin đã thêm sẵn thì vào được ngay. Người khác chờ duyệt, trừ khi admin bật auto_approve.
create or replace function private.link_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e text := lower(new.email); n text := coalesce(nullif(btrim(left(new.raw_user_meta_data ->> 'name', 80)), ''), split_part(lower(new.email), '@', 1));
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
grant execute on function private.my_role() to authenticated;
revoke all on function public.save_record(text, text, jsonb, bigint, boolean), public.remove_record(text, text, bigint, boolean),
  public.save_account(text, text, text, text, boolean, text), public.remove_account(text), public.list_accounts(), public.set_auto_approve(boolean), public.my_account() from public, anon;
grant execute on function public.save_record(text, text, jsonb, bigint, boolean), public.remove_record(text, text, bigint, boolean),
  public.save_account(text, text, text, text, boolean, text), public.remove_account(text), public.list_accounts(), public.set_auto_approve(boolean), public.my_account() to authenticated;

notify pgrst, 'reload schema';
