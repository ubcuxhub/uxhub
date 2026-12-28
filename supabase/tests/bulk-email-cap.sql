-- The daily bulk email cap (supabase/README.md, "Daily bulk email cap"): the
-- count starts at midnight UTC, whichever queue sent, and browser roles can't
-- reach it. Sharing it between concurrent claims is covered in
-- src/lib/supabase-helpers/bulk-email-cap.integration.test.ts.
reset role;
\o /dev/null
select set_config('request.jwt.claims', '{}', true);
\o

insert into public.events (
  short_description, starts_at, ends_at,
  name, description, regular_price, member_price, max_capacity, slug, status, reminder_schedule
)
values (
  'RLS cap', now() + interval '20 hours', now() + interval '22 hours', 'RLS Cap',
  'RLS bulk email cap', 0, 0, 10, 'rls-bulk-email-cap', 'draft', '1d'
)
returning id \gset cap_event_
update public.events set status = 'active' where id = :'cap_event_id';

with members as (
  insert into public.user_info (email, first_name, last_name, role_access)
  select 'rls-cap-' || n || '@example.test', 'Cap', 'Member', 'basic' from generate_series(1, 5) n
  returning id
)
insert into public.event_tickets (event_id, user_id, created_at)
select :'cap_event_id', id, now() - interval '2 days' from members;

select set_config('rls.cap_event_id', :'cap_event_id', true) \g /dev/null

do $$
declare
  v_event uuid[] := array[current_setting('rls.cap_event_id')::uuid];
  v_day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_ids uuid[];
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(v_role, 'bulk_email', 'usage') then
      raise exception '% can use the bulk_email schema', v_role;
    end if;
  end loop;

  select array_agg(send_id) into v_ids from public.claim_event_reminders(3, v_event, 10);
  if cardinality(v_ids) <> 3 or bulk_email.allowance(10, 10, v_event) <> 7 then
    raise exception 'claims in flight are not counted';
  end if;

  -- Sent in the last moment of yesterday, the first of today, and now.
  update event_reminders.sends set sent_at = v_day_start - interval '1 microsecond' where id = v_ids[1];
  update event_reminders.sends set sent_at = v_day_start where id = v_ids[2];
  update event_reminders.sends set sent_at = now() where id = v_ids[3];
  if bulk_email.allowance(10, 10, v_event) <> 8 then
    raise exception 'the count does not start at midnight UTC';
  end if;

  -- A claim whose route died is retried, so it no longer holds a place.
  update event_reminders.sends
  set sent_at = null, claimed_at = now() - interval '15 minutes' where id = v_ids[3];
  if bulk_email.allowance(10, 10, v_event) <> 9 then
    raise exception 'a stale claim still counts';
  end if;

  if bulk_email.allowance(10, 0, v_event) <> 0 or bulk_email.allowance(10, 1, v_event) <> 0
     or bulk_email.allowance(10, null, v_event) <> 10 or bulk_email.allowance(4, 70, v_event) <> 4 then
    raise exception 'the allowance is wrong at its limits';
  end if;
end $$;
