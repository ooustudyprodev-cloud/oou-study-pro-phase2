-- ════════════════════════════════════════════════════════════════════════
-- Group chats v1 (v2.14.0)
-- Two permanent room types only, created automatically from the student record:
--   fac:<Faculty name>          every department in the faculty, every level
--   dep:<DEPT>:<LEVEL>          one department and one level (100L never sees 200L)
-- Students move rooms by themselves each session: a new session means a new code with
-- the new level, so the department room follows the code's level.
-- Text messages only. Real name always shown, plus an optional group tag per room.
-- Class Rep and Assistant Rep per department room (chosen by the admin) can pin and
-- remove messages in their room and skip slow mode. Slow mode: 30 seconds.
-- Messages older than 4 months are deleted automatically.
-- All access goes through SECURITY DEFINER functions; the tables have RLS on and no
-- policies, so nobody can read or write them directly.
-- ════════════════════════════════════════════════════════════════════════

create table if not exists public.chat_messages (
  id          bigserial primary key,
  room        text not null,
  code        text,                       -- sender's study code (null for admin posts)
  sender_name text not null,
  sender_role text not null default 'student' check (sender_role in ('student','rep','asst','admin')),
  dept        text,
  level       text,
  body        text not null check (char_length(body) between 1 and 1000),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  text
);
create index if not exists chat_messages_room_id on public.chat_messages (room, id desc);
create index if not exists chat_messages_created on public.chat_messages (created_at);
create index if not exists chat_messages_code_room on public.chat_messages (code, room, created_at desc);

create table if not exists public.chat_aliases (
  code  text not null,
  room  text not null,
  alias text not null check (char_length(alias) between 1 and 24),
  updated_at timestamptz not null default now(),
  primary key (code, room)
);

create table if not exists public.chat_roles (
  room text not null,
  role text not null check (role in ('rep','asst')),
  code text not null,
  set_at timestamptz not null default now(),
  primary key (room, role),
  unique (room, code)
);

create table if not exists public.chat_pins (
  room       text primary key,
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  pinned_by  text,
  pinned_at  timestamptz not null default now()
);

create table if not exists public.chat_restrictions (
  code   text primary key,
  kind   text not null check (kind in ('mute','ban')),
  until  timestamptz,                    -- null = until lifted
  reason text,
  set_by uuid,
  set_at timestamptz not null default now()
);

create table if not exists public.chat_reports (
  id          bigserial primary key,
  message_id  bigint not null references public.chat_messages(id) on delete cascade,
  room        text not null,
  reporter    text not null,
  reason      text,
  status      text not null default 'open' check (status in ('open','removed','dismissed')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  unique (message_id, reporter)
);

alter table public.chat_messages     enable row level security;
alter table public.chat_aliases      enable row level security;
alter table public.chat_roles        enable row level security;
alter table public.chat_pins         enable row level security;
alter table public.chat_restrictions enable row level security;
alter table public.chat_reports      enable row level security;
grant select, insert, update, delete on public.chat_messages, public.chat_aliases, public.chat_roles,
  public.chat_pins, public.chat_restrictions, public.chat_reports to service_role;
grant usage, select on sequence public.chat_messages_id_seq, public.chat_reports_id_seq to service_role;

-- ── helpers ─────────────────────────────────────────────────────────────

-- The calling student's chat identity, or an error. Checks seat, expiry and login lock.
create or replace function public._chat_me(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb; fac text; rkind text; runtil timestamptz;
begin
  if p_code is null or not exists (select 1 from student_owners o where o.uid = auth.uid() and o.code = p_code) then
    raise exception 'not_member' using errcode = 'P0001';
  end if;
  if not student_area_open() then raise exception 'locked' using errcode = 'P0001'; end if;
  select data into s from students where id = p_code;
  if s is null then raise exception 'not_member' using errcode = 'P0001'; end if;
  if nullif(s->>'expiry','') is not null and (s->>'expiry')::timestamptz < now() then
    raise exception 'expired' using errcode = 'P0001';
  end if;
  select kind, until into rkind, runtil from chat_restrictions where code = p_code and (until is null or until > now());
  if rkind = 'ban' then raise exception 'banned' using errcode = 'P0001'; end if;
  select data->>'faculty' into fac from departments where id = s->>'dept';
  return jsonb_build_object(
    'code', p_code, 'name', coalesce(nullif(trim(s->>'name'),''), 'Student'),
    'dept', s->>'dept', 'level', s->>'level', 'faculty', fac,
    'muted', coalesce(rkind = 'mute', false), 'mutedUntil', runtil);
end $$;

create or replace function public._chat_rooms_of(me jsonb)
returns text[] language sql immutable as $$
  select array_remove(array[
    case when me->>'faculty' is not null then 'fac:' || (me->>'faculty') end,
    case when me->>'dept' is not null and me->>'level' is not null then 'dep:' || (me->>'dept') || ':' || (me->>'level') end
  ], null)
$$;

create or replace function public._chat_title(p_room text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_room like 'fac:%' then substr(p_room, 5)
    when p_room like 'dep:%' then coalesce((select data->>'name' from departments where id = split_part(p_room, ':', 2)), split_part(p_room, ':', 2))
                                  || ' · ' || split_part(p_room, ':', 3)
    else p_room end
$$;

-- Students who belong to a room (for counts and the rep picker)
create or replace function public._chat_room_codes(p_room text)
returns table (code text, name text, dept text, level text) language sql stable security definer set search_path = public as $$
  select s.id, coalesce(nullif(trim(s.data->>'name'),''), 'Student'), s.data->>'dept', s.data->>'level'
  from students s
  left join departments d on d.id = s.data->>'dept'
  where (nullif(s.data->>'expiry','') is null or (s.data->>'expiry')::timestamptz >= now())
    and case
      when p_room like 'fac:%' then d.data->>'faculty' = substr(p_room, 5)
      when p_room like 'dep:%' then s.data->>'dept' = split_part(p_room, ':', 2) and s.data->>'level' = split_part(p_room, ':', 3)
      else false end
$$;

create or replace function public._chat_role(p_room text, p_code text)
returns text language sql stable security definer set search_path = public as $$
  select role from chat_roles where room = p_room and code = p_code
$$;

-- Message rows as the app sees them (last 4 months only, newest 80)
create or replace function public._chat_feed(p_room text, p_me text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x.id), '[]'::jsonb) from (
    select m.id, m.code = p_me as mine, m.sender_name as name, a.alias, m.sender_role as role,
           m.dept, m.level, case when m.deleted_at is null then m.body end as body,
           m.deleted_at is not null as removed, m.created_at as at
    from chat_messages m
    left join chat_aliases a on a.code = m.code and a.room = m.room
    where m.room = p_room and m.created_at > now() - interval '4 months'
    order by m.id desc limit 80
  ) x
$$;

create or replace function public._chat_pin_of(p_room text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'name', m.sender_name, 'role', m.sender_role, 'body', m.body, 'at', m.created_at)
  from chat_pins p join chat_messages m on m.id = p.message_id and m.deleted_at is null
  where p.room = p_room
$$;

create or replace function public._chat_purge()
returns void language sql security definer set search_path = public as $$
  delete from chat_messages where created_at < now() - interval '4 months'
$$;

-- ── student functions ───────────────────────────────────────────────────

create or replace function public.chat_my_rooms(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); rooms text[] := _chat_rooms_of(me);
begin
  return jsonb_build_object('me', me, 'rooms', coalesce((
    select jsonb_agg(jsonb_build_object(
      'room', r, 'kind', case when r like 'fac:%' then 'faculty' else 'class' end,
      'title', _chat_title(r),
      'members', (select count(*) from _chat_room_codes(r)),
      'myRole', _chat_role(r, p_code),
      'alias', (select alias from chat_aliases where code = p_code and room = r),
      'last', (select jsonb_build_object('id', m.id, 'name', m.sender_name, 'body', case when m.deleted_at is null then m.body end, 'at', m.created_at)
               from chat_messages m where m.room = r and m.created_at > now() - interval '4 months' order by m.id desc limit 1)
    ) order by r desc) from unnest(rooms) r), '[]'::jsonb));
end $$;

create or replace function public.chat_fetch(p_code text, p_room text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); last_at timestamptz; myrole text;
begin
  if not (p_room = any(_chat_rooms_of(me))) then raise exception 'not_member' using errcode = 'P0001'; end if;
  myrole := _chat_role(p_room, p_code);
  select max(created_at) into last_at from chat_messages where code = p_code and room = p_room;
  return jsonb_build_object(
    'room', p_room, 'title', _chat_title(p_room), 'kind', case when p_room like 'fac:%' then 'faculty' else 'class' end,
    'messages', _chat_feed(p_room, p_code), 'pin', _chat_pin_of(p_room),
    'myRole', myrole, 'muted', (me->>'muted')::boolean, 'mutedUntil', me->'mutedUntil',
    'alias', (select alias from chat_aliases where code = p_code and room = p_room),
    'reps', (select coalesce(jsonb_object_agg(r.role, coalesce(nullif(trim(s.data->>'name'),''),'Student')), '{}'::jsonb)
             from chat_roles r join students s on s.id = r.code where r.room = p_room),
    'slowWait', case when myrole is not null or last_at is null then 0
                     else greatest(0, 30 - floor(extract(epoch from now() - last_at)))::int end);
end $$;

create or replace function public.chat_send(p_code text, p_room text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); body text := trim(coalesce(p_body,'')); myrole text; last_at timestamptz; nid bigint;
begin
  if not (p_room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if (me->>'muted')::boolean then return jsonb_build_object('ok', false, 'error', 'muted', 'until', me->'mutedUntil'); end if;
  if body = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if char_length(body) > 1000 then return jsonb_build_object('ok', false, 'error', 'too_long'); end if;
  myrole := _chat_role(p_room, p_code);
  if myrole is null then
    select max(created_at) into last_at from chat_messages where code = p_code and room = p_room;
    if last_at is not null and now() - last_at < interval '30 seconds' then
      return jsonb_build_object('ok', false, 'error', 'slow', 'wait', ceil(30 - extract(epoch from now() - last_at))::int);
    end if;
  end if;
  insert into chat_messages (room, code, sender_name, sender_role, dept, level, body)
  values (p_room, p_code, me->>'name', coalesce(myrole, 'student'), me->>'dept', me->>'level', body)
  returning id into nid;
  if random() < 0.05 then perform _chat_purge(); end if;
  return jsonb_build_object('ok', true, 'id', nid, 'wait', case when myrole is null then 30 else 0 end);
end $$;

create or replace function public.chat_set_alias(p_code text, p_room text, p_alias text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); a text := left(regexp_replace(trim(coalesce(p_alias,'')), '\s+', ' ', 'g'), 24);
begin
  if not (p_room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if a = '' then delete from chat_aliases where code = p_code and room = p_room;
  else insert into chat_aliases (code, room, alias) values (p_code, p_room, a)
       on conflict (code, room) do update set alias = excluded.alias, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'alias', nullif(a,''));
end $$;

create or replace function public.chat_report(p_code text, p_msg bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); m record;
begin
  select * into m from chat_messages where id = p_msg and deleted_at is null;
  if not found or not (m.room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if m.code = p_code then return jsonb_build_object('ok', false, 'error', 'own_message'); end if;
  insert into chat_reports (message_id, room, reporter, reason) values (p_msg, m.room, p_code, left(coalesce(p_reason,''), 200))
  on conflict (message_id, reporter) do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- Own message, or Class Rep / Assistant Rep in that room
create or replace function public.chat_delete(p_code text, p_msg bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); m record;
begin
  select * into m from chat_messages where id = p_msg and deleted_at is null;
  if not found or not (m.room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if m.code is distinct from p_code and (_chat_role(m.room, p_code) is null or m.sender_role = 'admin') then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  update chat_messages set deleted_at = now(), deleted_by = case when m.code = p_code then 'self' else _chat_role(m.room, p_code) end where id = p_msg;
  delete from chat_pins where message_id = p_msg;
  return jsonb_build_object('ok', true);
end $$;

-- Class Rep / Assistant Rep pin (p_msg null = unpin)
create or replace function public.chat_pin(p_code text, p_room text, p_msg bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code);
begin
  if not (p_room = any(_chat_rooms_of(me))) or _chat_role(p_room, p_code) is null then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if p_msg is null then delete from chat_pins where room = p_room; return jsonb_build_object('ok', true); end if;
  if not exists (select 1 from chat_messages where id = p_msg and room = p_room and deleted_at is null) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  insert into chat_pins (room, message_id, pinned_by) values (p_room, p_msg, _chat_role(p_room, p_code))
  on conflict (room) do update set message_id = excluded.message_id, pinned_by = excluded.pinned_by, pinned_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ── admin functions ─────────────────────────────────────────────────────

create or replace function public.chat_admin_rooms()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((
    with rooms as (
      select distinct 'fac:' || (d.data->>'faculty') as room from students s join departments d on d.id = s.data->>'dept'
       where d.data->>'faculty' is not null and (nullif(s.data->>'expiry','') is null or (s.data->>'expiry')::timestamptz >= now())
      union
      select distinct 'dep:' || (s.data->>'dept') || ':' || (s.data->>'level') from students s
       where s.data->>'dept' is not null and s.data->>'level' is not null and (nullif(s.data->>'expiry','') is null or (s.data->>'expiry')::timestamptz >= now())
      union
      select distinct room from chat_messages where created_at > now() - interval '4 months'
    )
    select jsonb_agg(jsonb_build_object(
      'room', r.room, 'kind', case when r.room like 'fac:%' then 'faculty' else 'class' end, 'title', _chat_title(r.room),
      'members', (select count(*) from _chat_room_codes(r.room)),
      'today', (select count(*) from chat_messages m where m.room = r.room and m.created_at > date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
      'reports', (select count(*) from chat_reports c where c.room = r.room and c.status = 'open'),
      'reps', (select coalesce(jsonb_object_agg(cr.role, jsonb_build_object('code', cr.code, 'name', coalesce(nullif(trim(s.data->>'name'),''),'Student'))), '{}'::jsonb)
               from chat_roles cr left join students s on s.id = cr.code where cr.room = r.room),
      'last', (select max(created_at) from chat_messages m where m.room = r.room)
    ) order by r.room) from rooms r), '[]'::jsonb);
end $$;

create or replace function public.chat_admin_fetch(p_room text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('room', p_room, 'title', _chat_title(p_room),
    'kind', case when p_room like 'fac:%' then 'faculty' else 'class' end,
    'pin', _chat_pin_of(p_room),
    'messages', coalesce((select jsonb_agg(x order by x.id) from (
        select m.id, m.code, m.sender_name as name, a.alias, m.sender_role as role, m.dept, m.level, m.body,
               m.deleted_at is not null as removed, m.deleted_by, m.created_at as at,
               (select count(*) from chat_reports c where c.message_id = m.id and c.status = 'open') as reports,
               (select kind from chat_restrictions r where r.code = m.code and (r.until is null or r.until > now())) as restricted
        from chat_messages m left join chat_aliases a on a.code = m.code and a.room = m.room
        where m.room = p_room and m.created_at > now() - interval '4 months'
        order by m.id desc limit 120) x), '[]'::jsonb));
end $$;

create or replace function public.chat_admin_post(p_room text, p_body text, p_pin boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nid bigint; body text := trim(coalesce(p_body,''));
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if body = '' or char_length(body) > 1000 then return jsonb_build_object('ok', false, 'error', 'bad_body'); end if;
  if p_room !~ '^(fac:.+|dep:[^:]+:[^:]+)$' then return jsonb_build_object('ok', false, 'error', 'bad_room'); end if;
  insert into chat_messages (room, code, sender_name, sender_role, body)
  values (p_room, null, 'OOU Study Pro Admin', 'admin', body) returning id into nid;
  if p_pin then
    insert into chat_pins (room, message_id, pinned_by) values (p_room, nid, 'admin')
    on conflict (room) do update set message_id = excluded.message_id, pinned_by = 'admin', pinned_at = now();
  end if;
  perform _chat_purge();
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.chat_admin_delete(p_msg bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update chat_messages set deleted_at = now(), deleted_by = 'admin' where id = p_msg and deleted_at is null;
  delete from chat_pins where message_id = p_msg;
  update chat_reports set status = 'removed', resolved_at = now() where message_id = p_msg and status = 'open';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_admin_pin(p_room text, p_msg bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_msg is null then delete from chat_pins where room = p_room; return jsonb_build_object('ok', true); end if;
  insert into chat_pins (room, message_id, pinned_by)
  select p_room, id, 'admin' from chat_messages where id = p_msg and room = p_room and deleted_at is null
  on conflict (room) do update set message_id = excluded.message_id, pinned_by = 'admin', pinned_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- p_kind: 'mute' | 'ban' | 'clear'; p_hours null = until lifted
create or replace function public.chat_admin_restrict(p_code text, p_kind text, p_hours integer default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind = 'clear' then delete from chat_restrictions where code = p_code; return jsonb_build_object('ok', true); end if;
  if p_kind not in ('mute','ban') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  insert into chat_restrictions (code, kind, until, reason, set_by)
  values (p_code, p_kind, case when p_hours is null then null else now() + make_interval(hours => p_hours) end, left(p_reason, 200), auth.uid())
  on conflict (code) do update set kind = excluded.kind, until = excluded.until, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_admin_restrictions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'kind', r.kind, 'until', r.until, 'reason', r.reason, 'at', r.set_at,
      'name', coalesce(nullif(trim(s.data->>'name'),''),'Student'), 'dept', s.data->>'dept', 'level', s.data->>'level') order by r.set_at desc)
    from chat_restrictions r left join students s on s.id = r.code where r.until is null or r.until > now()), '[]'::jsonb);
end $$;

-- Class Rep / Assistant Rep for a department room (p_code null = remove)
create or replace function public.chat_admin_set_role(p_room text, p_role text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role not in ('rep','asst') or p_room not like 'dep:%' then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if p_code is null then delete from chat_roles where room = p_room and role = p_role; return jsonb_build_object('ok', true); end if;
  if not exists (select 1 from _chat_room_codes(p_room) c where c.code = p_code) then
    return jsonb_build_object('ok', false, 'error', 'not_in_room');
  end if;
  delete from chat_roles where room = p_room and (role = p_role or code = p_code);
  insert into chat_roles (room, role, code) values (p_room, p_role, p_code);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_admin_members(p_room text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'dept', c.dept, 'level', c.level) order by c.name)
                   from _chat_room_codes(p_room) c), '[]'::jsonb);
end $$;

create or replace function public.chat_admin_reports()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'messageId', m.id, 'room', r.room, 'title', _chat_title(r.room), 'reason', r.reason, 'at', r.created_at,
      'body', m.body, 'sender', m.sender_name, 'senderCode', m.code,
      'reporter', coalesce(nullif(trim(s.data->>'name'),''),'Student')) order by r.created_at desc)
    from chat_reports r join chat_messages m on m.id = r.message_id left join students s on s.id = r.reporter
    where r.status = 'open'), '[]'::jsonb);
end $$;

create or replace function public.chat_admin_resolve_report(p_id bigint, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare mid bigint;
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select message_id into mid from chat_reports where id = p_id;
  if mid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_action = 'remove' then perform chat_admin_delete(mid);
  else update chat_reports set status = 'dismissed', resolved_at = now() where message_id = mid and status = 'open';
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.chat_admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (select count(*) from chat_messages where created_at > date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'rooms', (select count(distinct room) from chat_messages where created_at > now() - interval '7 days'),
    'reports', (select count(*) from chat_reports where status = 'open'),
    'restricted', (select count(*) from chat_restrictions where until is null or until > now()));
end $$;

-- Only signed-in users may call these (each one checks who is calling)
do $$ declare f text; begin
  foreach f in array array[
    '_chat_me(text)','_chat_rooms_of(jsonb)','_chat_title(text)','_chat_room_codes(text)','_chat_role(text,text)',
    '_chat_feed(text,text)','_chat_pin_of(text)','_chat_purge()',
    'chat_my_rooms(text)','chat_fetch(text,text)','chat_send(text,text,text)','chat_set_alias(text,text,text)',
    'chat_report(text,bigint,text)','chat_delete(text,bigint)','chat_pin(text,text,bigint)',
    'chat_admin_rooms()','chat_admin_fetch(text)','chat_admin_post(text,text,boolean)','chat_admin_delete(bigint)',
    'chat_admin_pin(text,bigint)','chat_admin_restrict(text,text,integer,text)','chat_admin_restrictions()',
    'chat_admin_set_role(text,text,text)','chat_admin_members(text)','chat_admin_reports()',
    'chat_admin_resolve_report(bigint,text)','chat_admin_stats()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    if f not like '\_%' then execute format('grant execute on function public.%s to authenticated', f); end if;
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
