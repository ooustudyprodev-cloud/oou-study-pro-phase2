-- v2.16.0 · AI Study Assistant plans (Plus, Exam Week Pass) are paid through Paystack.
-- The server sets the price; after Paystack confirms the payment the plan is switched on by itself.
create table if not exists public.ai_orders (
  reference   text primary key,
  code        text not null,
  uid         uuid,
  plan        text not null check (plan in ('plus','exampass')),
  email       text not null,
  amount_kobo integer not null check (amount_kobo > 0),
  status      text not null default 'pending' check (status in ('pending','applied','failed')),
  expires_at  timestamptz,
  paystack    jsonb,
  created_at  timestamptz not null default now(),
  applied_at  timestamptz
);
create index if not exists ai_orders_code_idx on public.ai_orders (code, created_at desc);
alter table public.ai_orders enable row level security;
-- no policies: only the server (service_role) reads or writes it
revoke all on public.ai_orders from anon, authenticated;
grant all on public.ai_orders to service_role;

-- Prices in kobo, editable by the admin later (meta.self_serve.aiPrices). Defaults: Plus ₦2,500 · Exam Pass ₦4,500.
update public.meta
   set data = jsonb_set(coalesce(data,'{}'::jsonb), '{aiPrices}', '{"plus":250000,"exampass":450000}'::jsonb, true)
 where id = 'self_serve' and not (coalesce(data,'{}'::jsonb) ? 'aiPrices');

-- Switches the plan on for one paid order. Safe to call twice (webhook + the student's own check).
create or replace function public.ai_apply_order(p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o ai_orders; s jsonb; cur_plan text; cur_exp bigint; now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
        days int; base bigint; new_exp bigint;
begin
  select * into o from ai_orders where reference = p_ref for update;
  if not found then return jsonb_build_object('status','unknown'); end if;
  if o.status = 'applied' then return jsonb_build_object('status','applied','plan',o.plan,'expiresAt',(extract(epoch from o.expires_at)*1000)::bigint); end if;
  if o.status <> 'pending' then return jsonb_build_object('status',o.status); end if;
  select data into s from students where id = o.code for update;
  if s is null then return jsonb_build_object('status','no_student'); end if;
  days := case o.plan when 'plus' then 30 else 7 end;
  cur_plan := s->>'aiPlan';
  cur_exp := coalesce(nullif(s->>'aiPlanExpiresAt','')::bigint, 0);
  -- buying the same plan again adds the days on top; a different plan starts now
  base := case when cur_plan = o.plan and cur_exp > now_ms then cur_exp else now_ms end;
  new_exp := base + days::bigint * 86400000;
  update students set data = data || jsonb_build_object('aiPlan', o.plan, 'aiPlanExpiresAt', new_exp, 'aiPlanSource', 'paystack', 'aiPlanRef', o.reference)
   where id = o.code;
  update ai_orders set status = 'applied', applied_at = now(), expires_at = to_timestamp(new_exp / 1000.0) where reference = p_ref;
  return jsonb_build_object('status','applied','plan',o.plan,'expiresAt',new_exp);
end $$;
revoke all on function public.ai_apply_order(text) from public, anon, authenticated;
grant execute on function public.ai_apply_order(text) to service_role;
