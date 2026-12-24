-- Device reset requests: a student locked out by the device limit asks for a reset from the login screen;
-- an admin approves (the new device gets the seat, old devices are signed out) or dismisses it.
create table if not exists public.device_reset_requests (
  id          bigserial primary key,
  code        text not null,
  uid         uuid not null,
  device      text not null,
  label       text,
  note        text,
  status      text not null default 'pending' check (status in ('pending','approved','dismissed')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);
create index if not exists device_reset_requests_pending on public.device_reset_requests (status, created_at desc);
create unique index if not exists device_reset_requests_one_pending on public.device_reset_requests (code) where status = 'pending';
alter table public.device_reset_requests enable row level security;   -- no policies: only the functions below touch it
grant select, insert, update, delete on public.device_reset_requests to service_role;
grant usage, select on sequence public.device_reset_requests_id_seq to service_role;

-- Student (signed in anonymously, not seated): ask for a reset. Never reveals anything about the code's owner.
create or replace function public.request_device_reset(p_code text, p_device text, p_label text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- Any admin: list pending requests (plus the last 7 days of decisions) with the student's name and current devices.
create or replace function public.admin_device_requests()
returns table (id bigint, code text, name text, email text, label text, note text, status text, created_at timestamptz,
               resolved_at timestamptz, current_devices jsonb)
language sql stable security definer set search_path = public as $$
  select r.id, r.code, s.data->>'name', coalesce(s.data->>'email', s.data->'contact'->>'email'), r.label, r.note, r.status, r.created_at, r.resolved_at,
         coalesce((select jsonb_agg(jsonb_build_object('label', o.label, 'last_seen', o.last_seen) order by o.last_seen desc)
                     from public.student_owners o where o.code = r.code and o.device is not null), '[]'::jsonb)
    from public.device_reset_requests r
    left join public.students s on s.id = r.code
   where public.is_admin() and (r.status = 'pending' or r.resolved_at > now() - interval '7 days')
   order by (r.status = 'pending') desc, r.created_at desc
   limit 200
$$;

-- Full admin: approve (old devices lose the seat, the requesting device gets it) or dismiss.
create or replace function public.admin_resolve_device_request(p_id bigint, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- Student: has my request been decided? (only the session that asked can see it)
create or replace function public.device_reset_status(p_code text)
returns text language sql stable security definer set search_path = public as $$
  select status from public.device_reset_requests
   where code = public._norm_code(p_code) and uid = auth.uid()
   order by created_at desc limit 1
$$;

revoke all on function public.request_device_reset(text, text, text, text), public.admin_device_requests(),
                     public.admin_resolve_device_request(bigint, text), public.device_reset_status(text) from public;
grant execute on function public.request_device_reset(text, text, text, text), public.device_reset_status(text) to anon, authenticated;
grant execute on function public.admin_device_requests(), public.admin_resolve_device_request(bigint, text) to authenticated;
