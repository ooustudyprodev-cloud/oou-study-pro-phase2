-- ═══════════════════════════════════════════════════════════════════════════
-- v2.15.0
-- 1. Class rep claims: a student says "I am the Class Rep / Asst. Rep", 5 to 10
--    classmates confirm, then the admin approves. Only then does the role apply.
-- 2. Sales readiness: payment is refused for a department + level that has no
--    course with uploaded content, so nobody pays for an empty department.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. class rep claims ────────────────────────────────────────────────────
create table if not exists public.chat_rep_claims (
  id bigserial primary key,
  room text not null,
  role text not null check (role in ('rep','asst')),
  code text not null,
  name text not null default '',
  note text not null default '',
  status text not null default 'voting' check (status in ('voting','ready','approved','rejected','withdrawn','closed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists chat_rep_claims_room_idx on public.chat_rep_claims (room, status);
-- one open claim per student per room
create unique index if not exists chat_rep_claims_open_uq on public.chat_rep_claims (room, code) where status in ('voting','ready');

create table if not exists public.chat_rep_votes (
  claim_id bigint not null references public.chat_rep_claims(id) on delete cascade,
  room text not null,
  role text not null,
  voter text not null,
  created_at timestamptz not null default now(),
  primary key (claim_id, voter)
);
create index if not exists chat_rep_votes_voter_idx on public.chat_rep_votes (room, role, voter);

alter table public.chat_rep_claims enable row level security;
alter table public.chat_rep_votes  enable row level security;
grant select, insert, update, delete on public.chat_rep_claims, public.chat_rep_votes to service_role;
grant usage, select on sequence public.chat_rep_claims_id_seq to service_role;

-- Confirmations needed: 20% of the class, never fewer than 5, never more than 10.
create or replace function public._chat_rep_need(p_room text)
returns int language sql stable security definer set search_path = public as $$
  select least(10, greatest(5, ceil((select count(*) from _chat_room_codes(p_room)) * 0.2)::int))
$$;

-- Open claims in a room, as the calling student sees them
create or replace function public._chat_claims(p_room text, p_me text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'role', c.role, 'name', c.name, 'note', c.note, 'status', c.status, 'mine', c.code = p_me,
      'votes', (select count(*) from chat_rep_votes v where v.claim_id = c.id),
      'need', _chat_rep_need(p_room),
      'iVoted', exists (select 1 from chat_rep_votes v where v.claim_id = c.id and v.voter = p_me),
      'iVotedOther', exists (select 1 from chat_rep_votes v where v.room = p_room and v.role = c.role and v.voter = p_me and v.claim_id <> c.id
                               and exists (select 1 from chat_rep_claims o where o.id = v.claim_id and o.status in ('voting','ready')))
    ) order by c.role, c.id), '[]'::jsonb)
  from chat_rep_claims c where c.room = p_room and c.status in ('voting','ready')
$$;

create or replace function public.chat_rep_claim(p_code text, p_room text, p_role text, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); nid bigint;
begin
  if not (p_room = any(_chat_rooms_of(me))) or p_room not like 'dep:%' then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if p_role not in ('rep','asst') then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if _chat_role(p_room, p_code) = p_role then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  if exists (select 1 from chat_rep_claims where room = p_room and code = p_code and status in ('voting','ready')) then
    return jsonb_build_object('ok', false, 'error', 'open_claim');
  end if;
  insert into chat_rep_claims (room, role, code, name, note)
  values (p_room, p_role, p_code, me->>'name', left(trim(coalesce(p_note,'')), 140)) returning id into nid;
  return jsonb_build_object('ok', true, 'id', nid, 'need', _chat_rep_need(p_room));
end $$;

create or replace function public.chat_rep_vote(p_code text, p_claim bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); c chat_rep_claims; n int; need int;
begin
  select * into c from chat_rep_claims where id = p_claim and status in ('voting','ready');
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'gone'); end if;
  if not (c.room = any(_chat_rooms_of(me))) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if c.code = p_code then return jsonb_build_object('ok', false, 'error', 'own'); end if;
  -- one confirmation per student per seat: you cannot confirm two people for the same seat
  if exists (select 1 from chat_rep_votes v join chat_rep_claims o on o.id = v.claim_id
             where v.room = c.room and v.role = c.role and v.voter = p_code and v.claim_id <> c.id and o.status in ('voting','ready')) then
    return jsonb_build_object('ok', false, 'error', 'voted_other');
  end if;
  insert into chat_rep_votes (claim_id, room, role, voter) values (c.id, c.room, c.role, p_code) on conflict do nothing;
  select count(*) into n from chat_rep_votes where claim_id = c.id;
  need := _chat_rep_need(c.room);
  if n >= need and c.status = 'voting' then update chat_rep_claims set status = 'ready' where id = c.id; end if;
  return jsonb_build_object('ok', true, 'votes', n, 'need', need);
end $$;

create or replace function public.chat_rep_unvote(p_code text, p_claim bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code); c chat_rep_claims; n int;
begin
  select * into c from chat_rep_claims where id = p_claim and status in ('voting','ready');
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'gone'); end if;
  delete from chat_rep_votes where claim_id = c.id and voter = p_code;
  select count(*) into n from chat_rep_votes where claim_id = c.id;
  if n < _chat_rep_need(c.room) and c.status = 'ready' then update chat_rep_claims set status = 'voting' where id = c.id; end if;
  return jsonb_build_object('ok', true, 'votes', n);
end $$;

create or replace function public.chat_rep_withdraw(p_code text, p_claim bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me jsonb := _chat_me(p_code);
begin
  update chat_rep_claims set status = 'withdrawn', decided_at = now()
   where id = p_claim and code = p_code and status in ('voting','ready');
  return jsonb_build_object('ok', found);
end $$;

-- chat_fetch now also returns the open claims of the room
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
    'claims', case when p_room like 'dep:%' then _chat_claims(p_room, p_code) else '[]'::jsonb end,
    'members', (select count(*) from _chat_room_codes(p_room)),
    'slowWait', case when myrole is not null or last_at is null then 0
                     else greatest(0, 30 - floor(extract(epoch from now() - last_at)))::int end);
end $$;

-- Admin: claims list (ready ones first) with who confirmed
create or replace function public.chat_admin_rep_claims()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'room', c.room, 'title', _chat_title(c.room), 'role', c.role, 'code', c.code, 'name', c.name, 'note', c.note,
      'status', c.status, 'at', c.created_at, 'need', _chat_rep_need(c.room),
      'current', (select coalesce(nullif(trim(s.data->>'name'),''),'Student') from chat_roles r join students s on s.id = r.code where r.room = c.room and r.role = c.role),
      'voters', (select coalesce(jsonb_agg(jsonb_build_object('code', v.voter, 'name', coalesce(nullif(trim(s.data->>'name'),''),'Student')) order by v.created_at), '[]'::jsonb)
                 from chat_rep_votes v left join students s on s.id = v.voter where v.claim_id = c.id)
    ) order by (c.status = 'ready') desc, c.created_at) from chat_rep_claims c where c.status in ('voting','ready')), '[]'::jsonb);
end $$;

create or replace function public.chat_admin_rep_decide(p_id bigint, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c chat_rep_claims; n int;
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into c from chat_rep_claims where id = p_id and status in ('voting','ready');
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'gone'); end if;
  if p_action = 'reject' then
    update chat_rep_claims set status = 'rejected', decided_at = now() where id = c.id;
    return jsonb_build_object('ok', true);
  end if;
  if p_action <> 'approve' then return jsonb_build_object('ok', false, 'error', 'bad_action'); end if;
  select count(*) into n from chat_rep_votes where claim_id = c.id;
  if n < _chat_rep_need(c.room) then return jsonb_build_object('ok', false, 'error', 'not_enough', 'votes', n, 'need', _chat_rep_need(c.room)); end if;
  if not exists (select 1 from _chat_room_codes(c.room) x where x.code = c.code) then return jsonb_build_object('ok', false, 'error', 'not_in_room'); end if;
  delete from chat_roles where room = c.room and (role = c.role or code = c.code);
  insert into chat_roles (room, role, code) values (c.room, c.role, c.code);
  update chat_rep_claims set status = 'approved', decided_at = now() where id = c.id;
  -- other open claims for the same seat are closed
  update chat_rep_claims set status = 'closed', decided_at = now() where room = c.room and role = c.role and id <> c.id and status in ('voting','ready');
  return jsonb_build_object('ok', true);
end $$;

-- The admin can no longer hand out a seat directly; only remove one (p_code must be null).
create or replace function public.chat_admin_set_role(p_room text, p_role text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role not in ('rep','asst') or p_room not like 'dep:%' then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if p_code is not null then return jsonb_build_object('ok', false, 'error', 'needs_confirmations'); end if;
  delete from chat_roles where room = p_room and role = p_role;
  return jsonb_build_object('ok', true);
end $$;

-- stats now also count claims waiting for the admin
create or replace function public.chat_admin_claims_ready()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from chat_rep_claims where status = 'ready'
$$;

revoke all on function public._chat_rep_need(text), public._chat_claims(text, text), public.chat_admin_claims_ready() from public, anon, authenticated;
revoke all on function public.chat_rep_claim(text, text, text, text), public.chat_rep_vote(text, bigint), public.chat_rep_unvote(text, bigint),
  public.chat_rep_withdraw(text, bigint), public.chat_admin_rep_claims(), public.chat_admin_rep_decide(bigint, text) from public, anon;
grant execute on function public.chat_rep_claim(text, text, text, text), public.chat_rep_vote(text, bigint), public.chat_rep_unvote(text, bigint),
  public.chat_rep_withdraw(text, bigint), public.chat_admin_rep_claims(), public.chat_admin_rep_decide(bigint, text) to authenticated;

-- ── 2. sales readiness ─────────────────────────────────────────────────────
-- Level of a course code: first digit of the 3-digit number at the end (same rule as the app)
create or replace function public._code_level(p_code text)
returns text language sql immutable as $$
  select case when d between 1 and 5 then d || '00L' else '100L' end
  from (select coalesce(substring(coalesce(p_code,'') from '(\d)\d{2}\D*$')::int, 1) d) x
$$;

-- Courses of one department + level, and how many have content uploaded
create or replace function public._sales_stats(p_dept text, p_level text)
returns table (total int, ready int) language sql stable security definer set search_path = public as $$
  with keys as (
    select array_remove(array[upper(p_dept), nullif(upper((select data->>'parent' from departments where id = upper(p_dept))), '')], null) k
  ), cs as (
    select c.id as code from admin_extra_courses c, keys
    where _code_level(coalesce(c.data->>'code', c.id)) = p_level
      and case jsonb_typeof(c.data->'dept')
            when 'array' then exists (select 1 from jsonb_array_elements_text(c.data->'dept') x where upper(x) = any(keys.k))
            when 'string' then upper(c.data->>'dept') = any(keys.k)
            else false end
  )
  select count(*)::int,
         count(*) filter (where exists (select 1 from course_content t where t.id = cs.code and t.data <> '{}'::jsonb)
                             or exists (select 1 from course_textbook t where t.id = cs.code and t.data <> '{}'::jsonb)
                             or exists (select 1 from course_qbank t where t.id = cs.code and t.data <> '{}'::jsonb))::int
  from cs
$$;

-- Sales open for this department + level? (content uploaded, or the admin opened it by hand)
create or replace function public.sales_ready(p_dept text, p_level text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (data->'salesOverride'->>(upper(p_dept) || ':' || p_level))::boolean from meta where id = 'self_serve'), false)
      or (select ready > 0 from _sales_stats(p_dept, p_level))
$$;

-- For the purchase screen: { "ACC": ["100L","200L"], ... } — only what is open
create or replace function public.sales_ready_map()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(dept, levels), '{}'::jsonb) from (
    select d.id as dept, jsonb_agg(l order by l) as levels
    from departments d cross join unnest(array['100L','200L','300L','400L','500L']) l
    where sales_ready(d.id, l)
    group by d.id
  ) x
$$;

-- Admin: every department + level with its course counts and whether sales are open
create or replace function public.admin_sales_readiness()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ov jsonb;
begin
  if not is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select coalesce(data->'salesOverride', '{}'::jsonb) into ov from meta where id = 'self_serve';
  return coalesce((select jsonb_agg(jsonb_build_object(
      'dept', d.id, 'name', coalesce(d.data->>'name', d.id), 'faculty', d.data->>'faculty', 'level', l,
      'total', s.total, 'ready', s.ready, 'override', coalesce((ov->>(d.id || ':' || l))::boolean, false),
      'open', s.ready > 0 or coalesce((ov->>(d.id || ':' || l))::boolean, false),
      'students', (select count(*) from students st where st.data->>'dept' = d.id and st.data->>'level' = l)
    ) order by d.data->>'faculty', d.id, l)
    from departments d cross join unnest(array['100L','200L','300L','400L','500L']) l
    cross join lateral _sales_stats(d.id, l) s), '[]'::jsonb);
end $$;

-- Admin: open (or close again) sales for a department + level by hand
create or replace function public.admin_set_sales_override(p_dept text, p_level text, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k text := upper(p_dept) || ':' || p_level;
begin
  if not is_full_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_level not in ('100L','200L','300L','400L','500L') then return jsonb_build_object('ok', false, 'error', 'bad_level'); end if;
  update meta set data = case when p_on then jsonb_set(data, '{salesOverride}', coalesce(data->'salesOverride','{}'::jsonb) || jsonb_build_object(k, true))
                              else jsonb_set(data, '{salesOverride}', coalesce(data->'salesOverride','{}'::jsonb) - k) end
   where id = 'self_serve';
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public._code_level(text), public._sales_stats(text, text), public.sales_ready(text, text), public.sales_ready_map(),
  public.admin_sales_readiness(), public.admin_set_sales_override(text, text, boolean) from public, anon, authenticated;
grant execute on function public.sales_ready(text, text), public.sales_ready_map() to service_role;
grant execute on function public.admin_sales_readiness(), public.admin_set_sales_override(text, text, boolean) to authenticated;
