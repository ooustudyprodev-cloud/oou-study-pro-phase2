-- Command Center (v2.14.0): daily self-serve sales for the Overview chart, Lagos days.
create or replace function public.admin_sales_daily(p_days integer default 14)
returns jsonb language plpgsql stable security definer set search_path = public as $$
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
end $$;
revoke all on function public.admin_sales_daily(integer) from public, anon;
grant execute on function public.admin_sales_daily(integer) to authenticated, service_role;
