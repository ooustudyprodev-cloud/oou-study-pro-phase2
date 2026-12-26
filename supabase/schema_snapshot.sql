-- OOU Study Pro · full schema snapshot of the public schema (Supabase project vdqdfldnzlusxgpzrgyb)
-- Generated 2026-12-24 from the live database. Reference copy: tables, indexes, RLS, functions, triggers, policies, function grants.
-- For a brand-new Supabase project run this file once in the SQL editor, then the files in migrations/ are already included.
-- It contains NO data (no students, codes or payments).

create extension if not exists pg_stat_statements;

create extension if not exists pgcrypto;

create extension if not exists supabase_vault;

create extension if not exists "uuid-ossp";

create table if not exists public.admin_extra_courses (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint admin_extra_courses_pkey PRIMARY KEY (id)
);

create table if not exists public.admins (
  user_id uuid not null,
  role text not null default 'full'::text,
  display_name text,
  constraint admins_pkey PRIMARY KEY (user_id),
  constraint admins_role_check CHECK ((role = ANY (ARRAY['full'::text, 'viewer'::text])))
);

create table if not exists public.chat_aliases (
  code text not null,
  room text not null,
  alias text not null,
  updated_at timestamp with time zone not null default now(),
  constraint chat_aliases_pkey PRIMARY KEY (code, room),
  constraint chat_aliases_alias_check CHECK (((char_length(alias) >= 1) AND (char_length(alias) <= 24)))
);

create table if not exists public.chat_messages (
  id bigint not null default nextval('chat_messages_id_seq'::regclass),
  room text not null,
  code text,
  sender_name text not null,
  sender_role text not null default 'student'::text,
  dept text,
  level text,
  body text not null,
  created_at timestamp with time zone not null default now(),
  deleted_at timestamp with time zone,
  deleted_by text,
  constraint chat_messages_pkey PRIMARY KEY (id),
  constraint chat_messages_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 1000))),
  constraint chat_messages_sender_role_check CHECK ((sender_role = ANY (ARRAY['student'::text, 'rep'::text, 'asst'::text, 'admin'::text])))
);

create table if not exists public.chat_pins (
  room text not null,
  message_id bigint not null,
  pinned_by text,
  pinned_at timestamp with time zone not null default now(),
  constraint chat_pins_pkey PRIMARY KEY (room)
);

create table if not exists public.chat_reports (
  id bigint not null default nextval('chat_reports_id_seq'::regclass),
  message_id bigint not null,
  room text not null,
  reporter text not null,
  reason text,
  status text not null default 'open'::text,
  created_at timestamp with time zone not null default now(),
  resolved_at timestamp with time zone,
  constraint chat_reports_message_id_reporter_key UNIQUE (message_id, reporter),
  constraint chat_reports_pkey PRIMARY KEY (id),
  constraint chat_reports_status_check CHECK ((status = ANY (ARRAY['open'::text, 'removed'::text, 'dismissed'::text])))
);

create table if not exists public.chat_restrictions (
  code text not null,
  kind text not null,
  until timestamp with time zone,
  reason text,
  set_by uuid,
  set_at timestamp with time zone not null default now(),
  constraint chat_restrictions_pkey PRIMARY KEY (code),
  constraint chat_restrictions_kind_check CHECK ((kind = ANY (ARRAY['mute'::text, 'ban'::text])))
);

create table if not exists public.chat_roles (
  room text not null,
  role text not null,
  code text not null,
  set_at timestamp with time zone not null default now(),
  constraint chat_roles_room_code_key UNIQUE (room, code),
  constraint chat_roles_pkey PRIMARY KEY (room, role),
  constraint chat_roles_role_check CHECK ((role = ANY (ARRAY['rep'::text, 'asst'::text])))
);

create table if not exists public.course_content (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint course_content_pkey PRIMARY KEY (id)
);

create table if not exists public.course_lookups (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint course_lookups_pkey PRIMARY KEY (id)
);

create table if not exists public.course_overrides (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint course_overrides_pkey PRIMARY KEY (id)
);

create table if not exists public.course_qbank (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint course_qbank_pkey PRIMARY KEY (id)
);

create table if not exists public.course_textbook (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint course_textbook_pkey PRIMARY KEY (id)
);

create table if not exists public.departments (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint departments_pkey PRIMARY KEY (id)
);

create table if not exists public.device_reset_requests (
  id bigint not null default nextval('device_reset_requests_id_seq'::regclass),
  code text not null,
  uid uuid not null,
  device text not null,
  label text,
  note text,
  status text not null default 'pending'::text,
  created_at timestamp with time zone not null default now(),
  resolved_at timestamp with time zone,
  resolved_by uuid,
  constraint device_reset_requests_pkey PRIMARY KEY (id),
  constraint device_reset_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'dismissed'::text])))
);

create table if not exists public.faculties (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint faculties_pkey PRIMARY KEY (id)
);

create table if not exists public.login_attempts (
  id bigint not null default nextval('login_attempts_id_seq'::regclass),
  at timestamp with time zone not null default now(),
  uid uuid,
  ip text,
  constraint login_attempts_pkey PRIMARY KEY (id)
);

create table if not exists public.meta (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint meta_pkey PRIMARY KEY (id)
);

create table if not exists public.orders (
  reference text not null,
  plan text not null,
  email text not null,
  faculty text not null default ''::text,
  dept text not null,
  level text not null,
  amount_kobo integer not null,
  status text not null default 'pending'::text,
  code text,
  created_at timestamp with time zone not null default now(),
  paid_at timestamp with time zone,
  issuing_at timestamp with time zone,
  issued_at timestamp with time zone,
  expiry_at timestamp with time zone,
  email_sent boolean not null default false,
  paystack jsonb not null default '{}'::jsonb,
  courses jsonb not null default '[]'::jsonb,
  dropped jsonb not null default '[]'::jsonb,
  option text not null default ''::text,
  constraint orders_pkey PRIMARY KEY (reference),
  constraint orders_amount_kobo_check CHECK ((amount_kobo > 0)),
  constraint orders_plan_check CHECK ((plan = ANY (ARRAY['semester'::text, 'session'::text]))),
  constraint orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'issuing'::text, 'issued'::text, 'failed'::text])))
);

create table if not exists public.quiz_reviews (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint quiz_reviews_pkey PRIMARY KEY (id)
);

create table if not exists public.recovery_requests (
  id bigint not null,
  email text not null,
  at timestamp with time zone not null default now(),
  constraint recovery_requests_pkey PRIMARY KEY (id)
);

create table if not exists public.student_ai_sessions (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint student_ai_sessions_pkey PRIMARY KEY (id)
);

create table if not exists public.student_archive (
  id text not null,
  data jsonb not null,
  retired_at timestamp with time zone not null default now(),
  constraint student_archive_pkey PRIMARY KEY (id)
);

create table if not exists public.student_owners (
  code text not null,
  uid uuid,
  first_seen timestamp with time zone not null default now(),
  last_seen timestamp with time zone not null default now(),
  device text,
  label text,
  id bigint not null,
  constraint student_owners_pkey PRIMARY KEY (id)
);

create table if not exists public.student_pdf_history (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint student_pdf_history_pkey PRIMARY KEY (id)
);

create table if not exists public.student_pdf_usage (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint student_pdf_usage_pkey PRIMARY KEY (id)
);

create table if not exists public.student_scores (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint student_scores_pkey PRIMARY KEY (id)
);

create table if not exists public.students (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint students_pkey PRIMARY KEY (id)
);

create table if not exists public.submissions (
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint submissions_pkey PRIMARY KEY (id)
);

create table if not exists public.sync_stamps (
  id text not null,
  v bigint not null default 1,
  updated_at timestamp with time zone not null default now(),
  constraint sync_stamps_pkey PRIMARY KEY (id)
);

alter table public.admins add constraint admins_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.chat_pins add constraint chat_pins_message_id_fkey FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE;

alter table public.chat_reports add constraint chat_reports_message_id_fkey FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE;

CREATE INDEX chat_messages_code_room ON public.chat_messages USING btree (code, room, created_at DESC);

CREATE INDEX chat_messages_created ON public.chat_messages USING btree (created_at);

CREATE INDEX chat_messages_room_id ON public.chat_messages USING btree (room, id DESC);

CREATE UNIQUE INDEX device_reset_requests_one_pending ON public.device_reset_requests USING btree (code) WHERE (status = 'pending'::text);

CREATE INDEX device_reset_requests_pending ON public.device_reset_requests USING btree (status, created_at DESC);

CREATE INDEX login_attempts_at_idx ON public.login_attempts USING btree (at);

CREATE INDEX login_attempts_ip_idx ON public.login_attempts USING btree (ip, at);

CREATE INDEX login_attempts_uid_idx ON public.login_attempts USING btree (uid, at);

CREATE INDEX recovery_requests_email_at ON public.recovery_requests USING btree (email, at);

CREATE UNIQUE INDEX student_owners_code_device_uq ON public.student_owners USING btree (code, device) WHERE (device IS NOT NULL);

CREATE UNIQUE INDEX student_owners_code_uid_uq ON public.student_owners USING btree (code, uid) WHERE (uid IS NOT NULL);

CREATE INDEX student_owners_uid_idx ON public.student_owners USING btree (uid);

CREATE INDEX sync_stamps_updated_idx ON public.sync_stamps USING btree (updated_at);

alter table public.admin_extra_courses enable row level security;

alter table public.admins enable row level security;

alter table public.chat_aliases enable row level security;

alter table public.chat_messages enable row level security;

alter table public.chat_pins enable row level security;

alter table public.chat_reports enable row level security;

alter table public.chat_restrictions enable row level security;

alter table public.chat_roles enable row level security;

alter table public.course_content enable row level security;

alter table public.course_lookups enable row level security;

alter table public.course_overrides enable row level security;

alter table public.course_qbank enable row level security;

alter table public.course_textbook enable row level security;

alter table public.departments enable row level security;

alter table public.device_reset_requests enable row level security;

alter table public.faculties enable row level security;

alter table public.login_attempts enable row level security;

alter table public.meta enable row level security;

alter table public.orders enable row level security;

alter table public.quiz_reviews enable row level security;

alter table public.recovery_requests enable row level security;

alter table public.student_ai_sessions enable row level security;

alter table public.student_archive enable row level security;

alter table public.student_owners enable row level security;

alter table public.student_pdf_history enable row level security;

alter table public.student_pdf_usage enable row level security;

alter table public.student_scores enable row level security;

alter table public.students enable row level security;

alter table public.submissions enable row level security;

alter table public.sync_stamps enable row level security;

CREATE OR REPLACE FUNCTION public._chat_feed(p_room text, p_me text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(x order by x.id), '[]'::jsonb) from (
    select m.id, m.code = p_me as mine, m.sender_name as name, a.alias, m.sender_role as role,
           m.dept, m.level, case when m.deleted_at is null then m.body end as body,
           m.deleted_at is not null as removed, m.created_at as at
    from chat_messages m
    left join chat_aliases a on a.code = m.code and a.room = m.room
    where m.room = p_room and m.created_at > now() - interval '4 months'
    order by m.id desc limit 80
  ) x
$function$
;

CREATE OR REPLACE FUNCTION public._chat_me(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public._chat_pin_of(p_room text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', m.id, 'name', m.sender_name, 'role', m.sender_role, 'body', m.body, 'at', m.created_at)
  from chat_pins p join chat_messages m on m.id = p.message_id and m.deleted_at is null
  where p.room = p_room
$function$
;

CREATE OR REPLACE FUNCTION public._chat_purge()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  delete from chat_messages where created_at < now() - interval '4 months'
$function$
;

CREATE OR REPLACE FUNCTION public._chat_role(p_room text, p_code text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select role from chat_roles where room = p_room and code = p_code
$function$
;

CREATE OR REPLACE FUNCTION public._chat_room_codes(p_room text)
 RETURNS TABLE(code text, name text, dept text, level text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.id, coalesce(nullif(trim(s.data->>'name'),''), 'Student'), s.data->>'dept', s.data->>'level'
  from students s
  left join departments d on d.id = s.data->>'dept'
  where (nullif(s.data->>'expiry','') is null or (s.data->>'expiry')::timestamptz >= now())
    and case
      when p_room like 'fac:%' then d.data->>'faculty' = substr(p_room, 5)
      when p_room like 'dep:%' then s.data->>'dept' = split_part(p_room, ':', 2) and s.data->>'level' = split_part(p_room, ':', 3)
      else false end
$function$
;

CREATE OR REPLACE FUNCTION public._chat_rooms_of(me jsonb)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select array_remove(array[
    case when me->>'faculty' is not null then 'fac:' || (me->>'faculty') end,
    case when me->>'dept' is not null and me->>'level' is not null then 'dep:' || (me->>'dept') || ':' || (me->>'level') end
  ], null)
$function$
;

CREATE OR REPLACE FUNCTION public._chat_title(p_room text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when p_room like 'fac:%' then substr(p_room, 5)
    when p_room like 'dep:%' then coalesce((select data->>'name' from departments where id = split_part(p_room, ':', 2)), split_part(p_room, ':', 2))
                                  || ' · ' || split_part(p_room, ':', 3)
    else p_room end
$function$
;

CREATE OR REPLACE FUNCTION public._claim_seat(p_code text, p_uid uuid, p_device text, p_label text, p_max integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                       declare
                                         v_row   bigint;
                                           v_dev   text;
                                             v_seats int;
                                             begin
                                               p_device := left(btrim(coalesce(p_device, '')), 80);
                                                 p_label  := left(btrim(coalesce(p_label,  '')), 60);
                                                   if p_device = '' or p_uid is null then return jsonb_build_object('ok', false, 'reason', 'nodevice'); end if;

                                                     -- (a) this device already holds a seat for this code: keep it, attach it to this session
                                                       select id into v_row from public.student_owners where code = p_code and device = p_device;
                                                         if found then
                                                             delete from public.student_owners where code = p_code and uid = p_uid and id <> v_row;   -- the session's other row would clash
                                                                 update public.student_owners
                                                                        set uid = p_uid, last_seen = now(), label = coalesce(nullif(p_label, ''), label)
                                                                             where id = v_row;
                                                                                 return jsonb_build_object('ok', true);
                                                                                   end if;

                                                                                     -- (b) this session already has a row (an old login, or the same browser with a new device id)
                                                                                       select id, device into v_row, v_dev from public.student_owners where code = p_code and uid = p_uid;
                                                                                         if found then
                                                                                             if v_dev is null then                                   -- an old seat-less row must now fit inside the limit
                                                                                                   select count(*) into v_seats from public.student_owners where code = p_code and device is not null;
                                                                                                         if v_seats >= p_max then
                                                                                                                 delete from public.student_owners where id = v_row; -- over the limit: no leftover access
                                                                                                                         return jsonb_build_object('ok', false, 'reason', 'cap', 'max', p_max);
                                                                                                                               end if;
                                                                                                                                   end if;
                                                                                                                                       update public.student_owners
                                                                                                                                              set device = p_device, last_seen = now(), label = coalesce(nullif(p_label, ''), label)
                                                                                                                                                   where id = v_row;
                                                                                                                                                       return jsonb_build_object('ok', true);
                                                                                                                                                         end if;

                                                                                                                                                           -- (c) a new session on a new device: needs a free seat
                                                                                                                                                             select count(*) into v_seats from public.student_owners where code = p_code and device is not null;
                                                                                                                                                               if v_seats >= p_max then return jsonb_build_object('ok', false, 'reason', 'cap', 'max', p_max); end if;
                                                                                                                                                                 insert into public.student_owners (code, uid, device, label) values (p_code, p_uid, p_device, nullif(p_label, ''));
                                                                                                                                                                   return jsonb_build_object('ok', true);
                                                                                                                                                                   end $function$
;

CREATE OR REPLACE FUNCTION public._max_devices(p_rec jsonb)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
AS $function$
                                                                                                                                                                     select greatest(1, case when (p_rec ->> 'maxDevices') ~ '^[0-9]{1,3}$' then (p_rec ->> 'maxDevices')::int else 1 end)
                                                                                                                                                                     $function$
;

CREATE OR REPLACE FUNCTION public._norm_code(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select upper(regexp_replace(regexp_replace(btrim(coalesce(p, '')), '^OOU[[:space:]-]*', '', 'i'), '[[:space:]]+', '', 'g'))
$function$
;

CREATE OR REPLACE FUNCTION public.add_course(p_code text, p_name text, p_depts text[], p_units integer DEFAULT NULL::integer, p_status text DEFAULT NULL::text, p_de_level text DEFAULT NULL::text, p_de_depts text[] DEFAULT NULL::text[], p_audience text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
declare
  norm      text := public._norm_code(p_code);
  want      text[];
  have      text[];
  merged    text[];
  de_want   text[];
  de_have   text[];
  de_merged text[];
  cur_id    text;
  cur_data  jsonb;
  new_data  jsonb;
  notes     text := '';
begin
  if norm = '' then raise exception 'Course code is empty'; end if;

  select coalesce(array_agg(distinct upper(btrim(x))) filter (where btrim(x) <> ''), '{}'::text[])
    into want from unnest(coalesce(p_depts, '{}'::text[])) as x;
  if coalesce(array_length(want, 1), 0) = 0 then
    raise exception 'Give at least one department code for course %', norm;
  end if;

  select c.id, c.data into cur_id, cur_data
    from public.admin_extra_courses c
   where public._norm_code(c.id) = norm
   limit 1;

  -- ── brand-new course ──
  if cur_id is null then
    if p_de_depts is not null then
      select coalesce(array_agg(distinct upper(btrim(x))) filter (where btrim(x) <> ''), '{}'::text[])
        into de_want from unnest(p_de_depts) as x;
    end if;
    insert into public.admin_extra_courses (id, data)
    values (norm, jsonb_strip_nulls(jsonb_build_object(
      'code',     norm,
      'name',     coalesce(nullif(btrim(p_name), ''), norm),
      'icon',     '📚',
      'color',    '#3B6ED4',
      'bg',       'rgba(59,110,212,0.12)',
      'dept',     to_jsonb(want),
      'weeks',    12,
      'units',    p_units,
      'status',   p_status,
      'audience', nullif(p_audience, ''),
      'deLevel',  case when de_want is not null and array_length(de_want, 1) > 0 then p_de_level else null end,
      'deDepts',  case when de_want is not null and array_length(de_want, 1) > 0 then to_jsonb(de_want) else null end
    )));
    return 'created';
  end if;

  -- ── already there: never duplicate, never overwrite — only add what is missing ──
  new_data := cur_data;

  have := case jsonb_typeof(cur_data -> 'dept')
            when 'array'  then array(select jsonb_array_elements_text(cur_data -> 'dept'))
            when 'string' then array[cur_data ->> 'dept']
            else '{}'::text[] end;
  merged := have || array(select w from unnest(want) as w where not (w = any(have)));
  if coalesce(array_length(merged, 1), 0) <> coalesce(array_length(have, 1), 0) then
    new_data := jsonb_set(new_data, '{dept}', to_jsonb(merged));
    notes := notes || ' departments now: ' || array_to_string(merged, ',') || ';';
  end if;

  if p_de_depts is not null then
    select coalesce(array_agg(distinct upper(btrim(x))) filter (where btrim(x) <> ''), '{}'::text[])
      into de_want from unnest(p_de_depts) as x;
    de_have := case jsonb_typeof(cur_data -> 'deDepts')
                 when 'array' then array(select jsonb_array_elements_text(cur_data -> 'deDepts'))
                 else '{}'::text[] end;
    de_merged := de_have || array(select w from unnest(de_want) as w where not (w = any(de_have)));
    if coalesce(array_length(de_merged, 1), 0) <> coalesce(array_length(de_have, 1), 0) then
      new_data := jsonb_set(new_data, '{deDepts}', to_jsonb(de_merged));
      notes := notes || ' Direct Entry set;';
    end if;
    if p_de_level is not null and coalesce(cur_data ->> 'deLevel', '') <> p_de_level then
      new_data := jsonb_set(new_data, '{deLevel}', to_jsonb(p_de_level));
    end if;
  end if;

  if (coalesce(btrim(cur_data ->> 'name'), '') = '' or (cur_data ->> 'name') ilike '%(pending%')
     and nullif(btrim(coalesce(p_name, '')), '') is not null then
    new_data := jsonb_set(new_data, '{name}', to_jsonb(btrim(p_name)));
    notes := notes || ' name filled in;';
  end if;
  if (cur_data -> 'units') is null and p_units is not null then
    new_data := jsonb_set(new_data, '{units}', to_jsonb(p_units));
  end if;
  if (cur_data -> 'status') is null and p_status is not null then
    new_data := jsonb_set(new_data, '{status}', to_jsonb(p_status));
  end if;
  if (cur_data -> 'audience') is null and nullif(p_audience, '') is not null then
    new_data := jsonb_set(new_data, '{audience}', to_jsonb(p_audience));
  end if;

  if new_data is distinct from cur_data then
    update public.admin_extra_courses set data = new_data where id = cur_id;
    return 'already exists (' || cur_id || ') — not duplicated; updated:' || notes;
  end if;
  return 'already exists (' || cur_id || ') — nothing changed';
end $function$
;

CREATE OR REPLACE FUNCTION public.add_department(p_code text, p_name text, p_faculty text, p_parent text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
declare
  c text := upper(btrim(coalesce(p_code, '')));
  f text := btrim(coalesce(p_faculty, ''));
  fid text;
begin
  if c = '' or btrim(coalesce(p_name, '')) = '' or f = '' then
    raise exception 'Department code, name and faculty are all required';
  end if;
  select id into fid from public.faculties where lower(id) = lower(f) limit 1;
  if fid is null then
    raise exception 'Faculty "%" does not exist. Check the spelling, or create it first with add_faculty().', f;
  end if;
  if exists (select 1 from public.departments where id = c) then
    return 'department ' || c || ' already exists — nothing changed';
  end if;
  insert into public.departments (id, data)
  values (c, jsonb_strip_nulls(jsonb_build_object(
          'name', btrim(p_name), 'faculty', fid, 'parent', nullif(upper(btrim(coalesce(p_parent, ''))), ''))));
  return 'created department ' || c;
end $function$
;

CREATE OR REPLACE FUNCTION public.add_faculty(p_name text)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
declare f text := btrim(coalesce(p_name, ''));
begin
  if f = '' then raise exception 'Faculty name is empty'; end if;
  if exists (select 1 from public.faculties where lower(id) = lower(f)) then
    return 'faculty "' || f || '" already exists — nothing changed';
  end if;
  insert into public.faculties (id, data) values (f, 'true'::jsonb);
  return 'created faculty "' || f || '"';
end $function$
;

CREATE OR REPLACE FUNCTION public.add_programme(p_code text, p_name text, p_faculty text, p_department text, p_degree text, p_parent text DEFAULT NULL::text, p_refresh boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
AS $function$
declare
  c    text := upper(btrim(coalesce(p_code, '')));
  f    text := btrim(coalesce(p_faculty, ''));
  par  text := nullif(upper(btrim(coalesce(p_parent, ''))), '');
  fid  text;
  note text := '';
  newd jsonb;
begin
  if c = '' or btrim(coalesce(p_name, '')) = '' or f = '' then
    raise exception 'Code, programme name and faculty are all required';
  end if;
  if c !~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' then
    raise exception 'Code "%" must be capital letters/digits, with an optional -EDU style ending (e.g. ECO or ECO-EDU)', c;
  end if;
  if right(c, 4) = '-EDU' and p_degree is not null and p_degree !~* '(ed|b\.?ed)' then
    note := ' (note: -EDU code but the degree does not look like an Education degree)';
  end if;
  if par is not null and not exists (select 1 from public.departments where id = par) then
    raise exception 'Parent code "%" does not exist yet - create it first', par;
  end if;
  select id into fid from public.faculties where lower(id) = lower(f) limit 1;
  if fid is null then
    insert into public.faculties (id, data) values (f, 'true'::jsonb);
    fid := f;
    note := note || ' (faculty "' || f || '" was created)';
  end if;
  newd := jsonb_strip_nulls(jsonb_build_object(
            'name', btrim(p_name), 'faculty', fid,
            'department', nullif(btrim(coalesce(p_department, '')), ''),
            'degree', nullif(btrim(coalesce(p_degree, '')), ''),
            'parent', par));
  if exists (select 1 from public.departments where id = c) then
    if p_refresh then
      update public.departments set data = newd where id = c;
      return 'refreshed programme ' || c || note;
    end if;
    return 'programme ' || c || ' already exists - nothing changed (add , null, true to refresh it)';
  end if;
  insert into public.departments (id, data) values (c, newd);
  return 'created programme ' || c || ' (' || btrim(p_name) || ', ' || coalesce(p_degree, 'no degree') || ')' || note;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_activity()
 RETURNS TABLE(code text, devices integer, last_seen timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                 select o.code, (count(*) filter (where o.device is not null))::int, max(o.last_seen)
                                                                                                                                                                                                                                                                                                                                                                                     from public.student_owners o
                                                                                                                                                                                                                                                                                                                                                                                        where public.is_admin()
                                                                                                                                                                                                                                                                                                                                                                                           group by o.code
                                                                                                                                                                                                                                                                                                                                                                                           $function$
;

CREATE OR REPLACE FUNCTION public.admin_archive_list()
 RETURNS TABLE(code text, name text, dept text, level text, cohort text, reason text, note text, retired_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               select a.id, a.data -> 'record' ->> 'name', a.data -> 'record' ->> 'dept', a.data -> 'record' ->> 'level',
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        a.data -> 'record' ->> 'cohort', a.data ->> 'reason', a.data ->> 'note', a.retired_at
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            from public.student_archive a
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               where public.is_admin()
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  order by a.retired_at desc
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  $function$
;

CREATE OR REPLACE FUNCTION public.admin_device_requests()
 RETURNS TABLE(id bigint, code text, name text, email text, label text, note text, status text, created_at timestamp with time zone, resolved_at timestamp with time zone, current_devices jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.id, r.code, s.data->>'name', coalesce(s.data->>'email', s.data->'contact'->>'email'), r.label, r.note, r.status, r.created_at, r.resolved_at,
         coalesce((select jsonb_agg(jsonb_build_object('label', o.label, 'last_seen', o.last_seen) order by o.last_seen desc)
                     from public.student_owners o where o.code = r.code and o.device is not null), '[]'::jsonb)
    from public.device_reset_requests r
    left join public.students s on s.id = r.code
   where public.is_admin() and (r.status = 'pending' or r.resolved_at > now() - interval '7 days')
   order by (r.status = 'pending') desc, r.created_at desc
   limit 200
$function$
;

CREATE OR REPLACE FUNCTION public.admin_get_self_serve()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.is_admin() then coalesce((select data from public.meta where id = 'self_serve'), '{}'::jsonb) else null end
$function$
;

CREATE OR REPLACE FUNCTION public.admin_orders_list(p_limit integer DEFAULT 100)
 RETURNS TABLE(reference text, email text, dept text, level text, plan text, option text, amount_kobo integer, status text, code text, created_at timestamp with time zone, issued_at timestamp with time zone, email_sent boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.reference, o.email, o.dept, o.level, o.plan, o.option, o.amount_kobo,
         o.status, o.code, o.created_at, o.issued_at, o.email_sent
    from public.orders o
   where public.is_admin()
   order by o.created_at desc
   limit greatest(1, least(coalesce(p_limit, 100), 500))
$function$
;

CREATE OR REPLACE FUNCTION public.admin_reset_devices(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                       declare n int;
                                                                                                                                                                                                                                                                                                                                                                                                       begin
                                                                                                                                                                                                                                                                                                                                                                                                         if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                           delete from public.student_owners where code = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                             get diagnostics n = row_count;
                                                                                                                                                                                                                                                                                                                                                                                                               perform public.bump_stamp('student:' || p_code);     -- open apps re-check and take their seat again straight away
                                                                                                                                                                                                                                                                                                                                                                                                                 return jsonb_build_object('ok', true, 'removed', n);
                                                                                                                                                                                                                                                                                                                                                                                                                 end $function$
;

CREATE OR REPLACE FUNCTION public.admin_resolve_device_request(p_id bigint, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_action not in ('approve', 'dismiss') then return jsonb_build_object('ok', false, 'reason', 'bad_action'); end if;
  select * into r from public.device_reset_requests where id = p_id and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
  if p_action = 'approve' then
    delete from public.student_owners where code = r.code or (uid = r.uid and code = r.code);
    insert into public.student_owners (code, uid, device, label) values (r.code, r.uid, r.device, r.label);
    perform public.bump_stamp('student:' || r.code);                               -- open apps re-check their seat straight away
  end if;
  update public.device_reset_requests
     set status = case when p_action = 'approve' then 'approved' else 'dismissed' end, resolved_at = now(), resolved_by = auth.uid()
   where id = p_id;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_restore_student(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     declare a jsonb;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     begin
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         select data into a from public.student_archive where id = p_code for update;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           if not found then return jsonb_build_object('ok', false, 'reason', 'noarchive'); end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             if exists (select 1 from public.students where id = p_code) then return jsonb_build_object('ok', false, 'reason', 'exists'); end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               insert into public.students (id, data) values (p_code, a -> 'record');
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 if a ? 'overrides' and jsonb_typeof(a -> 'overrides') = 'object' then
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     insert into public.course_overrides (id, data) values (p_code, a -> 'overrides') on conflict (id) do nothing;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         delete from public.student_archive where id = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           return jsonb_build_object('ok', true);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           end $function$
;

CREATE OR REPLACE FUNCTION public.admin_retire_students(p_codes text[], p_reason text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                                 declare
                                                                                                                                                                                                                                                                                                                                                                                                                   c       text;
                                                                                                                                                                                                                                                                                                                                                                                                                     v_rec   jsonb;
                                                                                                                                                                                                                                                                                                                                                                                                                       n       int := 0;
                                                                                                                                                                                                                                                                                                                                                                                                                         v_skip  jsonb := '[]'::jsonb;
                                                                                                                                                                                                                                                                                                                                                                                                                         begin
                                                                                                                                                                                                                                                                                                                                                                                                                           if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                                             if p_codes is null or coalesce(array_length(p_codes, 1), 0) = 0 then
                                                                                                                                                                                                                                                                                                                                                                                                                                 return jsonb_build_object('retired', 0, 'skipped', v_skip);
                                                                                                                                                                                                                                                                                                                                                                                                                                   end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                     foreach c in array p_codes loop
                                                                                                                                                                                                                                                                                                                                                                                                                                         select data into v_rec from public.students where id = c for update;
                                                                                                                                                                                                                                                                                                                                                                                                                                             if not found then v_skip := v_skip || to_jsonb(c); continue; end if;

                                                                                                                                                                                                                                                                                                                                                                                                                                                 insert into public.student_archive (id, data) values (c, jsonb_build_object(
                                                                                                                                                                                                                                                                                                                                                                                                                                                         'record',    v_rec,
                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'scores',    (select s.data from public.student_scores   s where s.id = c),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                         'overrides', (select o.data from public.course_overrides o where o.id = c),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'suspended', coalesce((select (m.data -> 'codes') ? c from public.meta m where m.id = 'blacklist'), false),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         'reason',    left(coalesce(p_reason, ''), 40),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'note',      left(coalesce(p_note, ''), 300),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         'retiredAt', now(),
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 'retiredBy', auth.uid()))
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     on conflict (id) do update set data = excluded.data, retired_at = now();

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         delete from public.students      where id   = c;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             delete from public.student_owners where code = c;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 n := n + 1;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   end loop;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     return jsonb_build_object('retired', n, 'skipped', v_skip);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     end $function$
;

CREATE OR REPLACE FUNCTION public.admin_sales_daily(p_days integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d integer := greatest(1, least(coalesce(p_days, 14), 90));
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    with days as (
      select generate_series((now() at time zone 'Africa/Lagos')::date - (d - 1), (now() at time zone 'Africa/Lagos')::date, interval '1 day')::date as day
    ), sales as (
      select (coalesce(paid_at, issued_at, created_at) at time zone 'Africa/Lagos')::date as day, sum(amount_kobo) as kobo, count(*) as n
      from orders where status in ('issued', 'paid')
      group by 1
    )
    select jsonb_agg(jsonb_build_object('day', days.day, 'kobo', coalesce(s.kobo, 0), 'count', coalesce(s.n, 0)) order by days.day)
    from days left join sales s on s.day = days.day
  );
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_set_self_serve(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k text; v jsonb; add jsonb := '{}'::jsonb; sem1 date; sess date; d text; arr jsonb; item jsonb;
begin
  if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'settings must be an object'; end if;

  if p ? 'enabled' then
    if jsonb_typeof(p->'enabled') <> 'boolean' then raise exception 'enabled must be true or false'; end if;
    add := add || jsonb_build_object('enabled', p->'enabled');
  end if;

  if p ? 'prices' then
    if jsonb_typeof(p->'prices') <> 'object' then raise exception 'prices must be an object'; end if;
    foreach k in array array['semester','session'] loop
      v := p->'prices'->k;
      if v is null or jsonb_typeof(v) <> 'number' or (v::text)::numeric <= 0 or (v::text)::numeric > 100000000 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception 'price % must be a whole number of kobo above zero', k;
      end if;
    end loop;
    add := add || jsonb_build_object('prices', jsonb_build_object('semester', p->'prices'->'semester', 'session', p->'prices'->'session'));
  end if;

  if p ? 'sem1End' then
    if coalesce(p->>'sem1End','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'first semester end must be YYYY-MM-DD'; end if;
    sem1 := (p->>'sem1End')::date;
    add := add || jsonb_build_object('sem1End', p->>'sem1End');
  end if;
  if p ? 'sessionEnd' then
    if coalesce(p->>'sessionEnd','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'session end must be YYYY-MM-DD'; end if;
    sess := (p->>'sessionEnd')::date;
    add := add || jsonb_build_object('sessionEnd', p->>'sessionEnd');
  end if;
  if sem1 is not null and sess is not null and sess < sem1 then raise exception 'session end cannot be before the first-semester end'; end if;

  if p ? 'currentSemester' then
    if p->>'currentSemester' not in ('First','Second') then raise exception 'current semester must be First or Second'; end if;
    add := add || jsonb_build_object('currentSemester', p->>'currentSemester');
  end if;

  if p ? 'session' then
    if coalesce(p->>'session','') !~ '^\d{4}/\d{4}$' then raise exception 'session must look like 2026/2027'; end if;
    add := add || jsonb_build_object('session', p->>'session');
  end if;

  if p ? 'maxDevices' then
    if jsonb_typeof(p->'maxDevices') <> 'number' or (p->>'maxDevices')::numeric < 1 or (p->>'maxDevices')::numeric > 5 then raise exception 'max devices must be 1 to 5'; end if;
    add := add || jsonb_build_object('maxDevices', (p->>'maxDevices')::int);
  end if;

  if p ? 'options' then
    if jsonb_typeof(p->'options') <> 'object' then raise exception 'options must be an object of department -> list of streams'; end if;
    for d, arr in select key, value from jsonb_each(p->'options') loop
      if jsonb_typeof(arr) <> 'array' or jsonb_array_length(arr) > 20 then raise exception 'streams for % must be a list of up to 20', d; end if;
      for item in select value from jsonb_array_elements(arr) loop
        if jsonb_typeof(item) <> 'string' or length(item #>> '{}') = 0 or length(item #>> '{}') > 80 then raise exception 'each stream name for % must be text of 1 to 80 characters', d; end if;
      end loop;
    end loop;
    add := add || jsonb_build_object('options', p->'options');
  end if;

  insert into public.meta (id, data) values ('self_serve', add) on conflict (id) do update set data = public.meta.data || excluded.data;
  return (select data from public.meta where id = 'self_serve');
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_student_devices(p_code text)
 RETURNS TABLE(device_hint text, label text, first_seen timestamp with time zone, last_seen timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                             select right(o.device, 4), o.label, o.first_seen, o.last_seen
                                                                                                                                                                                                                                                                                                                                                                                                 from public.student_owners o
                                                                                                                                                                                                                                                                                                                                                                                                    where public.is_admin() and o.code = p_code and o.device is not null
                                                                                                                                                                                                                                                                                                                                                                                                       order by o.last_seen desc
                                                                                                                                                                                                                                                                                                                                                                                                       $function$
;

CREATE OR REPLACE FUNCTION public.ai_consume(p_code text, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                               declare v_today text := to_char(now() at time zone 'utc', 'YYYY-MM-DD'); v_data jsonb;
                                                                                                                                                                                                               begin
                                                                                                                                                                                                                 insert into public.student_pdf_usage as u (id, data)
                                                                                                                                                                                                                     values (p_code, jsonb_build_object('date', v_today, 'count', 1))
                                                                                                                                                                                                                       on conflict (id) do update
                                                                                                                                                                                                                           set data = case
                                                                                                                                                                                                                                 when u.data ->> 'date' = v_today
                                                                                                                                                                                                                                         then jsonb_set(u.data, '{count}', to_jsonb(coalesce((u.data ->> 'count')::int, 0) + 1))
                                                                                                                                                                                                                                               else jsonb_build_object('date', v_today, 'count', 1) end
                                                                                                                                                                                                                                                   where (u.data ->> 'date') is distinct from v_today
                                                                                                                                                                                                                                                          or coalesce((u.data ->> 'count')::int, 0) < p_limit
                                                                                                                                                                                                                                                            returning data into v_data;
                                                                                                                                                                                                                                                              if v_data is null then
                                                                                                                                                                                                                                                                  select data into v_data from public.student_pdf_usage where id = p_code;
                                                                                                                                                                                                                                                                      return jsonb_build_object('ok', false, 'count', coalesce((v_data ->> 'count')::int, 0), 'limit', p_limit);
                                                                                                                                                                                                                                                                        end if;
                                                                                                                                                                                                                                                                          return jsonb_build_object('ok', true, 'count', (v_data ->> 'count')::int, 'limit', p_limit);
                                                                                                                                                                                                                                                                          end $function$
;

CREATE OR REPLACE FUNCTION public.ai_refund(p_code text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                            update public.student_pdf_usage
                                                                                                                                                                                                                                                                                 set data = jsonb_set(data, '{count}', to_jsonb(greatest(coalesce((data ->> 'count')::int, 0) - 1, 0)))
                                                                                                                                                                                                                                                                                    where id = p_code and data ->> 'date' = to_char(now() at time zone 'utc', 'YYYY-MM-DD')
                                                                                                                                                                                                                                                                                    $function$
;

CREATE OR REPLACE FUNCTION public.bump_stamp(p_id text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ insert into public.sync_stamps (id) values (p_id)
                                                                                                                                                       on conflict (id) do update set v = public.sync_stamps.v + 1, updated_at = now() $function$
;

CREATE OR REPLACE FUNCTION public.bump_version()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
                                                      begin new.version := old.version + 1; new.updated_at := now(); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_delete(p_msg bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update chat_messages set deleted_at = now(), deleted_by = 'admin' where id = p_msg and deleted_at is null;
  delete from chat_pins where message_id = p_msg;
  update chat_reports set status = 'removed', resolved_at = now() where message_id = p_msg and status = 'open';
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_fetch(p_room text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_members(p_room text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'dept', c.dept, 'level', c.level) order by c.name)
                   from _chat_room_codes(p_room) c), '[]'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_pin(p_room text, p_msg bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_msg is null then delete from chat_pins where room = p_room; return jsonb_build_object('ok', true); end if;
  insert into chat_pins (room, message_id, pinned_by)
  select p_room, id, 'admin' from chat_messages where id = p_msg and room = p_room and deleted_at is null
  on conflict (room) do update set message_id = excluded.message_id, pinned_by = 'admin', pinned_at = now();
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_post(p_room text, p_body text, p_pin boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_reports()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'messageId', m.id, 'room', r.room, 'title', _chat_title(r.room), 'reason', r.reason, 'at', r.created_at,
      'body', m.body, 'sender', m.sender_name, 'senderCode', m.code,
      'reporter', coalesce(nullif(trim(s.data->>'name'),''),'Student')) order by r.created_at desc)
    from chat_reports r join chat_messages m on m.id = r.message_id left join students s on s.id = r.reporter
    where r.status = 'open'), '[]'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_resolve_report(p_id bigint, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare mid bigint;
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select message_id into mid from chat_reports where id = p_id;
  if mid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_action = 'remove' then perform chat_admin_delete(mid);
  else update chat_reports set status = 'dismissed', resolved_at = now() where message_id = mid and status = 'open';
  end if;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_restrict(p_code text, p_kind text, p_hours integer DEFAULT NULL::integer, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind = 'clear' then delete from chat_restrictions where code = p_code; return jsonb_build_object('ok', true); end if;
  if p_kind not in ('mute','ban') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  insert into chat_restrictions (code, kind, until, reason, set_by)
  values (p_code, p_kind, case when p_hours is null then null else now() + make_interval(hours => p_hours) end, left(p_reason, 200), auth.uid())
  on conflict (code) do update set kind = excluded.kind, until = excluded.until, reason = excluded.reason, set_by = excluded.set_by, set_at = now();
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_restrictions()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'kind', r.kind, 'until', r.until, 'reason', r.reason, 'at', r.set_at,
      'name', coalesce(nullif(trim(s.data->>'name'),''),'Student'), 'dept', s.data->>'dept', 'level', s.data->>'level') order by r.set_at desc)
    from chat_restrictions r left join students s on s.id = r.code where r.until is null or r.until > now()), '[]'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_rooms()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_set_role(p_room text, p_role text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_admin_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (select count(*) from chat_messages where created_at > date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'),
    'rooms', (select count(distinct room) from chat_messages where created_at > now() - interval '7 days'),
    'reports', (select count(*) from chat_reports where status = 'open'),
    'restricted', (select count(*) from chat_restrictions where until is null or until > now()));
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_delete(p_code text, p_msg bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_fetch(p_code text, p_room text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_my_rooms(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_pin(p_code text, p_room text, p_msg bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_report(p_code text, p_msg bigint, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me jsonb := _chat_me(p_code); m record;
begin
  select * into m from chat_messages where id = p_msg and deleted_at is null;
  if not found or not (m.room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if m.code = p_code then return jsonb_build_object('ok', false, 'error', 'own_message'); end if;
  insert into chat_reports (message_id, room, reporter, reason) values (p_msg, m.room, p_code, left(coalesce(p_reason,''), 200))
  on conflict (message_id, reporter) do nothing;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_send(p_code text, p_room text, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.chat_set_alias(p_code text, p_room text, p_alias text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me jsonb := _chat_me(p_code); a text := left(regexp_replace(trim(coalesce(p_alias,'')), '\s+', ' ', 'g'), 24);
begin
  if not (p_room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if a = '' then delete from chat_aliases where code = p_code and room = p_room;
  else insert into chat_aliases (code, room, alias) values (p_code, p_room, a)
       on conflict (code, room) do update set alias = excluded.alias, updated_at = now();
  end if;
  return jsonb_build_object('ok', true, 'alias', nullif(a,''));
end $function$
;

CREATE OR REPLACE FUNCTION public.delete_course(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            begin
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                perform pg_advisory_xact_lock(hashtext('course:' || p_code));
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  delete from public.course_content  where id = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    delete from public.course_textbook where id = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      delete from public.course_qbank    where id = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        return jsonb_build_object('ok', true);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        end $function$
;

CREATE OR REPLACE FUNCTION public.device_reset_status(p_code text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select status from public.device_reset_requests
   where code = public._norm_code(p_code) and uid = auth.uid()
   order by created_at desc limit 1
$function$
;

CREATE OR REPLACE FUNCTION public.has_seat()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_admin() or exists (select 1 from public.student_owners o where o.uid = auth.uid())
$function$
;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists (select 1 from public.admins where user_id = auth.uid()) $function$
;

CREATE OR REPLACE FUNCTION public.is_full_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists (select 1 from public.admins where user_id = auth.uid() and role = 'full') $function$
;

CREATE OR REPLACE FUNCTION public.jsonb_members(j jsonb)
 RETURNS SETOF text
 LANGUAGE sql
 IMMUTABLE
AS $function$
                                                                                                                                                                       select k from jsonb_object_keys(case when jsonb_typeof(j) = 'object' then j else '{}'::jsonb end) as k
                                                                                                                                                                         union all
                                                                                                                                                                           select e from jsonb_array_elements_text(case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end) as e
                                                                                                                                                                           $function$
;

CREATE OR REPLACE FUNCTION public.next_member_no()
 RETURNS bigint
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select nextval('public.student_member_seq')
$function$
;

CREATE OR REPLACE FUNCTION public.owns_code(p_code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.is_admin()
                          or exists (select 1 from public.student_owners o where o.uid = auth.uid() and o.code = p_code) $function$
;

CREATE OR REPLACE FUNCTION public.record_login(p_code text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                               update public.student_owners set last_seen = now() where code = p_code and uid = auth.uid()
                                                                                                                                                                                                                                                                                                                                                               $function$
;

CREATE OR REPLACE FUNCTION public.register_device(p_code text, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                   declare v_rec jsonb;
                                                                                                                                                                                                                                                                                                                                                   begin
                                                                                                                                                                                                                                                                                                                                                     if not public.student_area_open() then return jsonb_build_object('ok', false, 'reason', 'locked'); end if;
                                                                                                                                                                                                                                                                                                                                                       select data into v_rec from public.students where id = p_code for update;
                                                                                                                                                                                                                                                                                                                                                         if not found then return jsonb_build_object('ok', false, 'reason', 'nocode'); end if;
                                                                                                                                                                                                                                                                                                                                                           if public.is_admin() then return jsonb_build_object('ok', true); end if;
                                                                                                                                                                                                                                                                                                                                                             return public._claim_seat(p_code, auth.uid(), p_device, null, public._max_devices(v_rec));
                                                                                                                                                                                                                                                                                                                                                             end $function$
;

CREATE OR REPLACE FUNCTION public.request_device_reset(p_code text, p_device text, p_label text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_rec jsonb;
  v_recent int;
  v_pending record;
begin
  p_code   := public._norm_code(p_code);
  p_device := left(btrim(coalesce(p_device, '')), 80);
  if v_uid is null or p_code = '' or length(p_code) > 60 or p_device = '' then return jsonb_build_object('ok', false, 'reason', 'bad_request'); end if;
  select data into v_rec from public.students where id = p_code;
  if v_rec is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if exists (select 1 from public.student_owners where code = p_code and device = p_device) then
    return jsonb_build_object('ok', true, 'status', 'approved');                    -- this device already has the seat: just log in
  end if;
  select * into v_pending from public.device_reset_requests where code = p_code and status = 'pending';
  if found then
    update public.device_reset_requests
       set uid = v_uid, device = p_device, label = nullif(left(btrim(coalesce(p_label, '')), 60), ''),
           note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 300), ''), note), created_at = now()
     where id = v_pending.id;
    return jsonb_build_object('ok', true, 'status', 'pending');
  end if;
  select count(*) into v_recent from public.device_reset_requests where code = p_code and created_at > now() - interval '24 hours';
  if v_recent >= 3 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  insert into public.device_reset_requests (code, uid, device, label, note)
  values (p_code, v_uid, p_device, nullif(left(btrim(coalesce(p_label, '')), 60), ''), nullif(left(btrim(coalesce(p_note, '')), 300), ''));
  return jsonb_build_object('ok', true, 'status', 'pending');
end $function$
;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.save_course(p_code text, p_content jsonb, p_textbook jsonb, p_qbank jsonb, p_expect_version integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  declare v_ver int; v_new int;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  begin
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    if not public.is_full_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      if p_code is null or btrim(p_code) = '' or length(p_code) > 60 then raise exception 'bad course code'; end if;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        perform pg_advisory_xact_lock(hashtext('course:' || p_code));      -- two saves of the same course wait for each other

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          select version into v_ver from public.course_content where id = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            if found then
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                if p_expect_version is not null and v_ver <> p_expect_version then
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', v_ver);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          end if;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            elsif p_expect_version is not null and p_expect_version <> 0 then
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                return jsonb_build_object('ok', false, 'reason', 'conflict', 'version', 0);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  end if;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    insert into public.course_content  (id, data) values (p_code, coalesce(p_content,  '{}'::jsonb)) on conflict (id) do update set data = excluded.data;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      insert into public.course_textbook (id, data) values (p_code, coalesce(p_textbook, '{}'::jsonb)) on conflict (id) do update set data = excluded.data;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        insert into public.course_qbank    (id, data) values (p_code, coalesce(p_qbank,    '{}'::jsonb)) on conflict (id) do update set data = excluded.data;

                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          select version into v_new from public.course_content where id = p_code;
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            return jsonb_build_object('ok', true, 'version', v_new);
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            end $function$
;

CREATE OR REPLACE FUNCTION public.student_area_open()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.is_admin() or not coalesce((select (data->>'studentLoginLocked')::boolean from public.meta where id = 'access_control'), false) $function$
;

CREATE OR REPLACE FUNCTION public.student_claim_name(p_code text, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                             declare clean text := left(btrim(regexp_replace(coalesce(p_name,''), '[<>"`]', '', 'g')), 80);
                                                                                                                                                                                                                                                             begin
                                                                                                                                                                                                                                                               if not public.student_area_open() or clean = '' then return; end if;
                                                                                                                                                                                                                                                                 update public.students set data = jsonb_set(data, '{name}', to_jsonb(clean))
                                                                                                                                                                                                                                                                    where id = p_code and coalesce(btrim(data->>'name'), '') = '';
                                                                                                                                                                                                                                                                    end $function$
;

CREATE OR REPLACE FUNCTION public.student_login(p_code text, p_device text DEFAULT NULL::text, p_label text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                     declare
                                                                                                                                                                       v_uid   uuid := auth.uid();
                                                                                                                                                                         v_ip    text;
                                                                                                                                                                           v_hdr   text;
                                                                                                                                                                             v_rec   jsonb;
                                                                                                                                                                               v_susp  boolean;
                                                                                                                                                                                 v_f_uid int;
                                                                                                                                                                                   v_f_ip  int;
                                                                                                                                                                                     v_admin boolean;
                                                                                                                                                                                       v_max   int;
                                                                                                                                                                                         v_seat  jsonb;
                                                                                                                                                                                         begin
                                                                                                                                                                                           if not public.student_area_open() then return null; end if;
                                                                                                                                                                                             if v_uid is null or p_code is null or length(p_code) > 60 then return null; end if;
                                                                                                                                                                                               v_admin := public.is_admin();

                                                                                                                                                                                                 begin
                                                                                                                                                                                                     v_hdr := nullif(current_setting('request.headers', true), '');
                                                                                                                                                                                                         v_ip  := nullif(trim(split_part(coalesce((v_hdr::jsonb) ->> 'x-forwarded-for', ''), ',', 1)), '');
                                                                                                                                                                                                           exception when others then v_ip := null;
                                                                                                                                                                                                             end;
                                                                                                                                                                                                               v_ip := coalesce(v_ip, 'unknown');

                                                                                                                                                                                                                 select count(*) into v_f_uid from public.login_attempts where uid = v_uid and at > now() - interval '10 minutes';
                                                                                                                                                                                                                   select count(*) into v_f_ip  from public.login_attempts where ip  = v_ip  and at > now() - interval '10 minutes';
                                                                                                                                                                                                                     if v_f_uid >= 8 or v_f_ip >= 60 then
                                                                                                                                                                                                                         return jsonb_build_object('_rate_limited', true);
                                                                                                                                                                                                                           end if;

                                                                                                                                                                                                                             select s.data into v_rec from public.students s where s.id = p_code;
                                                                                                                                                                                                                               if v_rec is null then
                                                                                                                                                                                                                                   insert into public.login_attempts (uid, ip) values (v_uid, v_ip);
                                                                                                                                                                                                                                       if random() < 0.02 then delete from public.login_attempts where at < now() - interval '1 day'; end if;
                                                                                                                                                                                                                                           if exists (select 1 from public.student_archive a where a.id = p_code) then
                                                                                                                                                                                                                                                 return jsonb_build_object('_retired', true);
                                                                                                                                                                                                                                                     end if;
                                                                                                                                                                                                                                                         return null;
                                                                                                                                                                                                                                                           end if;

                                                                                                                                                                                                                                                             select coalesce((select (m.data -> 'codes') ? p_code from public.meta m where m.id = 'blacklist'), false) into v_susp;

                                                                                                                                                                                                                                                               if v_admin then
                                                                                                                                                                                                                                                                   v_seat := jsonb_build_object('ok', true);                       -- admins (and the admin preview) never use a seat
                                                                                                                                                                                                                                                                     elsif p_device is not null and btrim(p_device) <> '' then
                                                                                                                                                                                                                                                                         perform 1 from public.students where id = p_code for update;    -- one login per code at a time: seats can never be over-claimed
                                                                                                                                                                                                                                                                             select s.data into v_rec from public.students s where s.id = p_code;
                                                                                                                                                                                                                                                                                 if v_rec is null then return jsonb_build_object('_retired', true); end if;
                                                                                                                                                                                                                                                                                     v_max  := public._max_devices(v_rec);
                                                                                                                                                                                                                                                                                         v_seat := public._claim_seat(p_code, v_uid, p_device, p_label, v_max);
                                                                                                                                                                                                                                                                                             if random() < 0.02 then
                                                                                                                                                                                                                                                                                                   delete from public.student_owners where device is null and last_seen < now() - interval '60 days';
                                                                                                                                                                                                                                                                                                       end if;
                                                                                                                                                                                                                                                                                                         else
                                                                                                                                                                                                                                                                                                             -- app without a device id (the previous app version): only a session that already owns the code counts as seated;
                                                                                                                                                                                                                                                                                                                 -- it gets its seat through register_device() right after, exactly as before.
                                                                                                                                                                                                                                                                                                                     v_seat := jsonb_build_object('ok', exists (select 1 from public.student_owners o where o.uid = v_uid and o.code = p_code), 'reason', 'nodevice');
                                                                                                                                                                                                                                                                                                                         if (v_seat ->> 'ok')::boolean then
                                                                                                                                                                                                                                                                                                                               update public.student_owners set last_seen = now() where uid = v_uid and code = p_code;
                                                                                                                                                                                                                                                                                                                                   end if;
                                                                                                                                                                                                                                                                                                                                     end if;

                                                                                                                                                                                                                                                                                                                                       if (v_seat ->> 'reason') = 'cap' then
                                                                                                                                                                                                                                                                                                                                           -- over the limit: say so and reveal nothing about the student
                                                                                                                                                                                                                                                                                                                                               return jsonb_build_object('_device_blocked', true, '_max', coalesce((v_seat ->> 'max')::int, 1));
                                                                                                                                                                                                                                                                                                                                                 end if;

                                                                                                                                                                                                                                                                                                                                                   return v_rec || jsonb_build_object('_suspended', v_susp, '_seat', coalesce((v_seat ->> 'ok')::boolean, false));
                                                                                                                                                                                                                                                                                                                                                   end $function$
;

CREATE OR REPLACE FUNCTION public.student_set_option(p_code text, p_option text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                      declare cur text; opts jsonb; d text; ok boolean;
                                                                                                                                                                                                                                                                                                                                      begin
                                                                                                                                                                                                                                                                                                                                        if not public.student_area_open() then return false; end if;
                                                                                                                                                                                                                                                                                                                                          select data->>'dept', coalesce(data->>'option','') into d, cur from public.students where id = p_code;
                                                                                                                                                                                                                                                                                                                                            if not found or cur <> '' then return false; end if;
                                                                                                                                                                                                                                                                                                                                              select data->'options' into opts from public.departments where id = upper(btrim(d));
                                                                                                                                                                                                                                                                                                                                                select exists (select 1 from jsonb_array_elements_text(coalesce(opts,'[]'::jsonb)) o where lower(btrim(o)) = lower(btrim(p_option))) into ok;
                                                                                                                                                                                                                                                                                                                                                  if not ok then return false; end if;
                                                                                                                                                                                                                                                                                                                                                    update public.students set data = jsonb_set(data, '{option}', to_jsonb(btrim(p_option))) where id = p_code;
                                                                                                                                                                                                                                                                                                                                                      return true;
                                                                                                                                                                                                                                                                                                                                                      end $function$
;

CREATE OR REPLACE FUNCTION public.trg_stamp_blacklist()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                           declare c text;
                                                                                                                                                                           begin
                                                                                                                                                                             if new.id <> 'blacklist' then return null; end if;
                                                                                                                                                                               for c in
                                                                                                                                                                                   (select m from public.jsonb_members(coalesce(new.data -> 'codes', '{}'::jsonb)) m
                                                                                                                                                                                        except select m from public.jsonb_members(coalesce(case when tg_op = 'UPDATE' then old.data -> 'codes' end, '{}'::jsonb)) m)
                                                                                                                                                                                            union
                                                                                                                                                                                                (select m from public.jsonb_members(coalesce(case when tg_op = 'UPDATE' then old.data -> 'codes' end, '{}'::jsonb)) m
                                                                                                                                                                                                     except select m from public.jsonb_members(coalesce(new.data -> 'codes', '{}'::jsonb)) m)
                                                                                                                                                                                                       loop
                                                                                                                                                                                                           perform public.bump_stamp('student:' || c);
                                                                                                                                                                                                             end loop;
                                                                                                                                                                                                               return null;
                                                                                                                                                                                                               end $function$
;

CREATE OR REPLACE FUNCTION public.trg_stamp_course()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                       begin
                                                                                                                                                         perform public.bump_stamp('course:' || coalesce(new.id, old.id));
                                                                                                                                                           return null;
                                                                                                                                                           end $function$
;

CREATE OR REPLACE FUNCTION public.trg_stamp_student()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
                                                                                                                                                                                                                                                                                                                                                               begin
                                                                                                                                                                                                                                                                                                                                                                 if tg_op = 'DELETE' then
                                                                                                                                                                                                                                                                                                                                                                     perform public.bump_stamp('student:' || old.id);
                                                                                                                                                                                                                                                                                                                                                                       elsif tg_op = 'INSERT' or old.data is distinct from new.data then
                                                                                                                                                                                                                                                                                                                                                                           perform public.bump_stamp('student:' || new.id);
                                                                                                                                                                                                                                                                                                                                                                             end if;
                                                                                                                                                                                                                                                                                                                                                                               return null;
                                                                                                                                                                                                                                                                                                                                                                               end $function$
;

CREATE TRIGGER bump_version BEFORE UPDATE ON public.course_lookups FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.admin_extra_courses FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.course_content FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.course_overrides FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.course_qbank FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.course_textbook FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.departments FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.faculties FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.meta FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.quiz_reviews FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.student_ai_sessions FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.student_pdf_history FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.student_pdf_usage FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.student_scores FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER bump_version BEFORE UPDATE ON public.submissions FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TRIGGER stamp_blacklist AFTER INSERT OR UPDATE ON public.meta FOR EACH ROW WHEN ((new.id = 'blacklist'::text)) EXECUTE FUNCTION trg_stamp_blacklist();

CREATE TRIGGER stamp_course_content AFTER INSERT OR DELETE OR UPDATE ON public.course_content FOR EACH ROW EXECUTE FUNCTION trg_stamp_course();

CREATE TRIGGER stamp_course_qbank AFTER INSERT OR DELETE OR UPDATE ON public.course_qbank FOR EACH ROW EXECUTE FUNCTION trg_stamp_course();

CREATE TRIGGER stamp_course_textbook AFTER INSERT OR DELETE OR UPDATE ON public.course_textbook FOR EACH ROW EXECUTE FUNCTION trg_stamp_course();

CREATE TRIGGER stamp_students AFTER INSERT OR DELETE OR UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION trg_stamp_student();

create policy r on public.admin_extra_courses as PERMISSIVE for SELECT to authenticated using (true);

create policy w on public.admin_extra_courses as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy admins_read_self on public.admins as PERMISSIVE for SELECT to authenticated using ((user_id = auth.uid()));

create policy r on public.course_content as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND has_seat()));

create policy w on public.course_content as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy d on public.course_lookups as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i on public.course_lookups as PERMISSIVE for INSERT to authenticated with check ((student_area_open() AND has_seat()));

create policy r on public.course_lookups as PERMISSIVE for SELECT to authenticated using (is_admin());

create policy u on public.course_lookups as PERMISSIVE for UPDATE to authenticated using (is_full_admin()) with check (is_full_admin());

create policy r on public.course_overrides as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND owns_code(id)));

create policy w on public.course_overrides as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy r on public.course_qbank as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND has_seat()));

create policy w on public.course_qbank as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy r on public.course_textbook as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND has_seat()));

create policy w on public.course_textbook as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy r on public.departments as PERMISSIVE for SELECT to authenticated using (true);

create policy w on public.departments as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy r on public.faculties as PERMISSIVE for SELECT to authenticated using (true);

create policy w on public.faculties as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy attempts_admin on public.login_attempts as PERMISSIVE for SELECT to authenticated using (is_admin());

create policy r on public.meta as PERMISSIVE for SELECT to authenticated using ((is_admin() OR ((id <> ALL (ARRAY['devices'::text, 'today_logins'::text, 'blacklist'::text, 'notepad'::text, 'todos'::text])) AND (id !~~ 'adminnote:%'::text))));

create policy w_admin on public.meta as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy d on public.quiz_reviews as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i on public.quiz_reviews as PERMISSIVE for INSERT to authenticated with check ((student_area_open() AND owns_code("substring"(id, '^(.*)_[0-9]+_[a-z0-9]+$'::text))));

create policy r on public.quiz_reviews as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND owns_code("substring"(id, '^(.*)_[0-9]+_[a-z0-9]+$'::text))));

create policy u on public.quiz_reviews as PERMISSIVE for UPDATE to authenticated using ((student_area_open() AND owns_code("substring"(id, '^(.*)_[0-9]+_[a-z0-9]+$'::text)))) with check ((student_area_open() AND owns_code("substring"(id, '^(.*)_[0-9]+_[a-z0-9]+$'::text))));

create policy d on public.student_ai_sessions as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i on public.student_ai_sessions as PERMISSIVE for INSERT to authenticated with check ((student_area_open() AND owns_code(id)));

create policy r on public.student_ai_sessions as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND owns_code(id)));

create policy u on public.student_ai_sessions as PERMISSIVE for UPDATE to authenticated using ((student_area_open() AND owns_code(id))) with check ((student_area_open() AND owns_code(id)));

create policy archive_admin_read on public.student_archive as PERMISSIVE for SELECT to authenticated using (is_admin());

create policy owners_admin on public.student_owners as PERMISSIVE for ALL to authenticated using (is_admin()) with check (is_admin());

create policy d on public.student_pdf_history as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i on public.student_pdf_history as PERMISSIVE for INSERT to authenticated with check ((student_area_open() AND owns_code(id)));

create policy r on public.student_pdf_history as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND owns_code(id)));

create policy u on public.student_pdf_history as PERMISSIVE for UPDATE to authenticated using ((student_area_open() AND owns_code(id))) with check ((student_area_open() AND owns_code(id)));

create policy d on public.student_pdf_usage as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i_admin on public.student_pdf_usage as PERMISSIVE for INSERT to authenticated with check (is_full_admin());

create policy r on public.student_pdf_usage as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND owns_code(id)));

create policy u_admin on public.student_pdf_usage as PERMISSIVE for UPDATE to authenticated using (is_full_admin()) with check (is_full_admin());

create policy d on public.student_scores as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i on public.student_scores as PERMISSIVE for INSERT to authenticated with check ((student_area_open() AND owns_code(id)));

create policy r on public.student_scores as PERMISSIVE for SELECT to authenticated using ((student_area_open() AND owns_code(id)));

create policy u on public.student_scores as PERMISSIVE for UPDATE to authenticated using ((student_area_open() AND owns_code(id))) with check ((student_area_open() AND owns_code(id)));

create policy r on public.students as PERMISSIVE for SELECT to authenticated using (is_admin());

create policy w on public.students as PERMISSIVE for ALL to authenticated using (is_full_admin()) with check (is_full_admin());

create policy d on public.submissions as PERMISSIVE for DELETE to authenticated using (is_full_admin());

create policy i on public.submissions as PERMISSIVE for INSERT to authenticated with check (student_area_open());

create policy r on public.submissions as PERMISSIVE for SELECT to authenticated using (is_admin());

create policy u on public.submissions as PERMISSIVE for UPDATE to authenticated using (is_admin()) with check (is_admin());

create policy stamps_read on public.sync_stamps as PERMISSIVE for SELECT to authenticated using ((is_admin() OR (student_area_open() AND ((id ~~ 'course:%'::text) OR ((id ~~ 'student:%'::text) AND owns_code(substr(id, 9)))))));

revoke all on function _chat_feed(text,text) from public, anon, authenticated; grant execute on function _chat_feed(text,text) to service_role;

revoke all on function _chat_me(text) from public, anon, authenticated; grant execute on function _chat_me(text) to service_role;

revoke all on function _chat_pin_of(text) from public, anon, authenticated; grant execute on function _chat_pin_of(text) to service_role;

revoke all on function _chat_purge() from public, anon, authenticated; grant execute on function _chat_purge() to service_role;

revoke all on function _chat_role(text,text) from public, anon, authenticated; grant execute on function _chat_role(text,text) to service_role;

revoke all on function _chat_room_codes(text) from public, anon, authenticated; grant execute on function _chat_room_codes(text) to service_role;

revoke all on function _chat_rooms_of(jsonb) from public, anon, authenticated; grant execute on function _chat_rooms_of(jsonb) to service_role;

revoke all on function _chat_title(text) from public, anon, authenticated; grant execute on function _chat_title(text) to service_role;

revoke all on function _claim_seat(text,uuid,text,text,integer) from public, anon, authenticated; grant execute on function _claim_seat(text,uuid,text,text,integer) to service_role;

revoke all on function _max_devices(jsonb) from public, anon, authenticated; grant execute on function _max_devices(jsonb) to service_role;

revoke all on function _norm_code(text) from public, anon, authenticated; grant execute on function _norm_code(text) to service_role;

revoke all on function add_course(text,text,text[],integer,text,text,text[],text) from public, anon, authenticated; grant execute on function add_course(text,text,text[],integer,text,text,text[],text) to service_role;

revoke all on function add_department(text,text,text,text) from public, anon, authenticated; grant execute on function add_department(text,text,text,text) to service_role;

revoke all on function add_faculty(text) from public, anon, authenticated; grant execute on function add_faculty(text) to service_role;

revoke all on function add_programme(text,text,text,text,text,text,boolean) from public, anon, authenticated; grant execute on function add_programme(text,text,text,text,text,text,boolean) to service_role;

revoke all on function admin_activity() from public, anon, authenticated; grant execute on function admin_activity() to authenticated; grant execute on function admin_activity() to service_role;

revoke all on function admin_archive_list() from public, anon, authenticated; grant execute on function admin_archive_list() to authenticated; grant execute on function admin_archive_list() to service_role;

revoke all on function admin_device_requests() from public, anon, authenticated; grant execute on function admin_device_requests() to service_role; grant execute on function admin_device_requests() to authenticated;

revoke all on function admin_get_self_serve() from public, anon, authenticated; grant execute on function admin_get_self_serve() to authenticated; grant execute on function admin_get_self_serve() to service_role;

revoke all on function admin_orders_list(integer) from public, anon, authenticated; grant execute on function admin_orders_list(integer) to authenticated; grant execute on function admin_orders_list(integer) to service_role;

revoke all on function admin_reset_devices(text) from public, anon, authenticated; grant execute on function admin_reset_devices(text) to authenticated; grant execute on function admin_reset_devices(text) to service_role;

revoke all on function admin_resolve_device_request(bigint,text) from public, anon, authenticated; grant execute on function admin_resolve_device_request(bigint,text) to service_role; grant execute on function admin_resolve_device_request(bigint,text) to authenticated;

revoke all on function admin_restore_student(text) from public, anon, authenticated; grant execute on function admin_restore_student(text) to authenticated; grant execute on function admin_restore_student(text) to service_role;

revoke all on function admin_retire_students(text[],text,text) from public, anon, authenticated; grant execute on function admin_retire_students(text[],text,text) to authenticated; grant execute on function admin_retire_students(text[],text,text) to service_role;

revoke all on function admin_sales_daily(integer) from public, anon, authenticated; grant execute on function admin_sales_daily(integer) to service_role; grant execute on function admin_sales_daily(integer) to authenticated;

revoke all on function admin_set_self_serve(jsonb) from public, anon, authenticated; grant execute on function admin_set_self_serve(jsonb) to authenticated; grant execute on function admin_set_self_serve(jsonb) to service_role;

revoke all on function admin_student_devices(text) from public, anon, authenticated; grant execute on function admin_student_devices(text) to authenticated; grant execute on function admin_student_devices(text) to service_role;

revoke all on function ai_consume(text,integer) from public, anon, authenticated; grant execute on function ai_consume(text,integer) to service_role;

revoke all on function ai_refund(text) from public, anon, authenticated; grant execute on function ai_refund(text) to service_role;

revoke all on function bump_stamp(text) from public, anon, authenticated; grant execute on function bump_stamp(text) to service_role;

revoke all on function bump_version() from public, anon, authenticated; grant execute on function bump_version() to service_role;

revoke all on function chat_admin_delete(bigint) from public, anon, authenticated; grant execute on function chat_admin_delete(bigint) to service_role; grant execute on function chat_admin_delete(bigint) to authenticated;

revoke all on function chat_admin_fetch(text) from public, anon, authenticated; grant execute on function chat_admin_fetch(text) to service_role; grant execute on function chat_admin_fetch(text) to authenticated;

revoke all on function chat_admin_members(text) from public, anon, authenticated; grant execute on function chat_admin_members(text) to service_role; grant execute on function chat_admin_members(text) to authenticated;

revoke all on function chat_admin_pin(text,bigint) from public, anon, authenticated; grant execute on function chat_admin_pin(text,bigint) to service_role; grant execute on function chat_admin_pin(text,bigint) to authenticated;

revoke all on function chat_admin_post(text,text,boolean) from public, anon, authenticated; grant execute on function chat_admin_post(text,text,boolean) to service_role; grant execute on function chat_admin_post(text,text,boolean) to authenticated;

revoke all on function chat_admin_reports() from public, anon, authenticated; grant execute on function chat_admin_reports() to service_role; grant execute on function chat_admin_reports() to authenticated;

revoke all on function chat_admin_resolve_report(bigint,text) from public, anon, authenticated; grant execute on function chat_admin_resolve_report(bigint,text) to service_role; grant execute on function chat_admin_resolve_report(bigint,text) to authenticated;

revoke all on function chat_admin_restrict(text,text,integer,text) from public, anon, authenticated; grant execute on function chat_admin_restrict(text,text,integer,text) to service_role; grant execute on function chat_admin_restrict(text,text,integer,text) to authenticated;

revoke all on function chat_admin_restrictions() from public, anon, authenticated; grant execute on function chat_admin_restrictions() to service_role; grant execute on function chat_admin_restrictions() to authenticated;

revoke all on function chat_admin_rooms() from public, anon, authenticated; grant execute on function chat_admin_rooms() to service_role; grant execute on function chat_admin_rooms() to authenticated;

revoke all on function chat_admin_set_role(text,text,text) from public, anon, authenticated; grant execute on function chat_admin_set_role(text,text,text) to service_role; grant execute on function chat_admin_set_role(text,text,text) to authenticated;

revoke all on function chat_admin_stats() from public, anon, authenticated; grant execute on function chat_admin_stats() to service_role; grant execute on function chat_admin_stats() to authenticated;

revoke all on function chat_delete(text,bigint) from public, anon, authenticated; grant execute on function chat_delete(text,bigint) to service_role; grant execute on function chat_delete(text,bigint) to authenticated;

revoke all on function chat_fetch(text,text) from public, anon, authenticated; grant execute on function chat_fetch(text,text) to service_role; grant execute on function chat_fetch(text,text) to authenticated;

revoke all on function chat_my_rooms(text) from public, anon, authenticated; grant execute on function chat_my_rooms(text) to service_role; grant execute on function chat_my_rooms(text) to authenticated;

revoke all on function chat_pin(text,text,bigint) from public, anon, authenticated; grant execute on function chat_pin(text,text,bigint) to service_role; grant execute on function chat_pin(text,text,bigint) to authenticated;

revoke all on function chat_report(text,bigint,text) from public, anon, authenticated; grant execute on function chat_report(text,bigint,text) to service_role; grant execute on function chat_report(text,bigint,text) to authenticated;

revoke all on function chat_send(text,text,text) from public, anon, authenticated; grant execute on function chat_send(text,text,text) to service_role; grant execute on function chat_send(text,text,text) to authenticated;

revoke all on function chat_set_alias(text,text,text) from public, anon, authenticated; grant execute on function chat_set_alias(text,text,text) to service_role; grant execute on function chat_set_alias(text,text,text) to authenticated;

revoke all on function delete_course(text) from public, anon, authenticated; grant execute on function delete_course(text) to authenticated; grant execute on function delete_course(text) to service_role;

revoke all on function device_reset_status(text) from public, anon, authenticated; grant execute on function device_reset_status(text) to service_role; grant execute on function device_reset_status(text) to anon; grant execute on function device_reset_status(text) to authenticated;

revoke all on function has_seat() from public, anon, authenticated; grant execute on function has_seat() to authenticated; grant execute on function has_seat() to service_role;

revoke all on function is_admin() from public, anon, authenticated; grant execute on function is_admin() to service_role;

revoke all on function is_full_admin() from public, anon, authenticated; grant execute on function is_full_admin() to service_role;

revoke all on function jsonb_members(jsonb) from public, anon, authenticated; grant execute on function jsonb_members(jsonb) to service_role;

revoke all on function next_member_no() from public, anon, authenticated; grant execute on function next_member_no() to service_role;

revoke all on function owns_code(text) from public, anon, authenticated; grant execute on function owns_code(text) to authenticated; grant execute on function owns_code(text) to service_role;

revoke all on function record_login(text) from public, anon, authenticated; grant execute on function record_login(text) to authenticated; grant execute on function record_login(text) to service_role;

revoke all on function register_device(text,text) from public, anon, authenticated; grant execute on function register_device(text,text) to authenticated; grant execute on function register_device(text,text) to service_role;

revoke all on function request_device_reset(text,text,text,text) from public, anon, authenticated; grant execute on function request_device_reset(text,text,text,text) to service_role; grant execute on function request_device_reset(text,text,text,text) to anon; grant execute on function request_device_reset(text,text,text,text) to authenticated;

revoke all on function rls_auto_enable() from public, anon, authenticated; grant execute on function rls_auto_enable() to service_role;

revoke all on function save_course(text,jsonb,jsonb,jsonb,integer) from public, anon, authenticated; grant execute on function save_course(text,jsonb,jsonb,jsonb,integer) to authenticated; grant execute on function save_course(text,jsonb,jsonb,jsonb,integer) to service_role;

revoke all on function student_area_open() from public, anon, authenticated; grant execute on function student_area_open() to service_role;

revoke all on function student_claim_name(text,text) from public, anon, authenticated; grant execute on function student_claim_name(text,text) to authenticated; grant execute on function student_claim_name(text,text) to service_role;

revoke all on function student_login(text,text,text) from public, anon, authenticated; grant execute on function student_login(text,text,text) to authenticated; grant execute on function student_login(text,text,text) to service_role;

revoke all on function student_set_option(text,text) from public, anon, authenticated; grant execute on function student_set_option(text,text) to authenticated; grant execute on function student_set_option(text,text) to service_role;

revoke all on function trg_stamp_blacklist() from public, anon, authenticated; grant execute on function trg_stamp_blacklist() to service_role;

revoke all on function trg_stamp_course() from public, anon, authenticated; grant execute on function trg_stamp_course() to service_role;

revoke all on function trg_stamp_student() from public, anon, authenticated; grant execute on function trg_stamp_student() to service_role;

-- Table privileges (missing service_role grants caused the "sales closed" bug)
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.admin_extra_courses to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.admin_extra_courses to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.admins to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.admins to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_aliases to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_aliases to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.chat_aliases to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_messages to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_messages to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.chat_messages to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_pins to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_pins to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.chat_pins to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_reports to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_reports to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.chat_reports to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_restrictions to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_restrictions to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.chat_restrictions to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_roles to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.chat_roles to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.chat_roles to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_content to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_content to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_lookups to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_lookups to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_overrides to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_overrides to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_qbank to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_qbank to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_textbook to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.course_textbook to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.departments to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.departments to service_role;
grant REFERENCES, TRIGGER, TRUNCATE on table public.device_reset_requests to anon;
grant REFERENCES, TRIGGER, TRUNCATE on table public.device_reset_requests to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.device_reset_requests to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.faculties to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.faculties to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.login_attempts to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.login_attempts to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.meta to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.meta to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.orders to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.orders to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.quiz_reviews to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.quiz_reviews to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.recovery_requests to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.recovery_requests to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_ai_sessions to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_ai_sessions to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_archive to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_archive to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_owners to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_owners to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_pdf_history to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_pdf_history to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_pdf_usage to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_pdf_usage to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_scores to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.student_scores to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.students to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.students to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.submissions to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.submissions to service_role;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.sync_stamps to authenticated;
grant DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE on table public.sync_stamps to service_role;

-- Realtime: the app listens for live changes on these tables
alter publication supabase_realtime add table public.meta, public.students, public.departments, public.faculties, public.admin_extra_courses, public.course_overrides, public.course_content, public.course_textbook, public.course_qbank, public.submissions, public.course_lookups, public.sync_stamps;

-- Storage: one public bucket for uploads
insert into storage.buckets (id, name, public) values ('uploads', 'uploads', true) on conflict (id) do nothing;
