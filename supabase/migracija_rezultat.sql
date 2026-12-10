-- Rezultat ispitivanja PASS / FAIL (uz svaki upis ispitivanja u povijesti)
-- Pokretanje: Supabase → SQL Editor → New query → zalijepiti → Run (sigurno i više puta)
alter table public.events add column if not exists result text;
alter table public.events drop constraint if exists events_result_chk;
alter table public.events add constraint events_result_chk check (result is null or result in ('PASS', 'FAIL'));

-- pogled caps_v: uz naziv ispitivanja i rezultat (npr. "OVT PASS, Udarni napon FAIL") te oznaka has_fail
drop view if exists public.caps_v;
create view public.caps_v with (security_invoker = on) as
select c.*,
       p.name     as project_name,
       p.invoiced as project_invoiced,
       p.closed   as project_closed,
       (select string_agg(distinct e.test_type || coalesce(' ' || e.result, ''), ', ')
          from public.events e where e.capacitor_id = c.id and e.kind = 'pokus') as tests,
       exists (select 1 from public.events e where e.capacitor_id = c.id and e.kind = 'pokus' and e.result = 'FAIL') as has_fail,
       (select ph.path from public.photos ph where ph.capacitor_id = c.id order by ph.id limit 1) as photo
from public.capacitors c
left join public.projects p on p.id = c.project_id;

-- pogled events_v treba ponovno stvoriti da uključi novi stupac
drop view if exists public.events_v;
create view public.events_v with (security_invoker = on) as
select e.*, c.code, p.name as project_name
from public.events e
join public.capacitors c on c.id = e.capacitor_id
left join public.projects p on p.id = c.project_id;

revoke all on public.caps_v, public.events_v from anon;
grant select on public.caps_v, public.events_v to authenticated;
