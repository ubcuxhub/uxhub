-- The Emails tab's functions (supabase/README.md, "Event emails tab"): browser
-- roles reach none of them, and the counts are right for the records only a
-- direct write can make: backfilled, stale, exhausted and out-of-time sends,
-- and purchases from before receipts were retried. What the jobs claim, and
-- saving, is in src/lib/supabase-helpers/event-emails.integration.test.ts.
reset role;
\o /dev/null
select set_config('request.jwt.claims', '{}', true);
\o

do $$
declare
  v_role text;
  v_function text;
begin
  foreach v_function in array array[
    'public.event_email_status(uuid)',
    'public.bulk_emails_used_today()',
    'public.save_event_decision_message(uuid, text, jsonb, jsonb)',
    'public.save_event_reminder_schedule(uuid, text, text)',
    'public.save_event_email_message(uuid, text, jsonb, jsonb)',
    'public.save_event_application_received(uuid, boolean, boolean)',
    'public.save_event_email(uuid, text, boolean, text[], jsonb, jsonb)',
    'public.event_reminder_choice(uuid)',
    'public.claimed_email_still_on(uuid)'
  ] loop
    foreach v_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(v_role, v_function, 'execute') then
        raise exception '% can call %', v_role, v_function;
      end if;
    end loop;
    if not has_function_privilege('service_role', v_function, 'execute') then
      raise exception 'the service role cannot call %', v_function;
    end if;
  end loop;
  if has_function_privilege('service_role', 'bulk_email.used_today(uuid[])', 'execute') then
    raise exception 'the service role can call the private count directly';
  end if;
  -- Written only through the functions above, and closed to browser roles.
  if not (select relrowsecurity from pg_class where oid = 'public.event_email_settings'::regclass)
    or has_table_privilege('service_role', 'public.event_email_settings', 'insert, update, delete')
    or not has_table_privilege('service_role', 'public.event_email_settings', 'select') then
    raise exception 'event_email_settings has the wrong access';
  end if;
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_role, 'public.event_email_settings', 'select, insert, update, delete') then
      raise exception '% can reach event_email_settings', v_role;
    end if;
  end loop;
end $$;

insert into public.events (
  short_description, starts_at, ends_at,
  name, description, regular_price, member_price, max_capacity, slug,
  registration_opens_at, registration_closes_at, status, requires_application, reminder_schedule
)
values (
  'RLS email status', now() + interval '20 hours', now() + interval '30 hours', 'RLS Email Status',
  'RLS email status', 10, 0, 50, 'rls-email-status',
  now() - interval '9 days', now() - interval '5 days', 'draft', true, 'both'
)
returning id \gset status_event_
insert into public.event_application_questions (event_id, question, response_type)
values (:'status_event_id', 'Why?', 'long_text');
update public.events set status = 'active' where id = :'status_event_id';
insert into public.event_application_settings (event_id, decisions_release_at)
values (:'status_event_id', now() - interval '1 hour');
select set_config('rls.status_event_id', :'status_event_id', true) \g /dev/null

create function pg_temp.status_member(p_name text) returns uuid language sql as $$
  insert into public.user_info (email, first_name, last_name, role_access)
  values ('rls-status-' || p_name || '@example.test', 'Status', 'Member', 'basic') returning id
$$;
create function pg_temp.status_application(p_name text, p_status text, p_expires timestamptz default null)
returns uuid language sql as $$
  insert into public.event_applications (event_id, user_id, status, submitted_at, offer_expires_at)
  values (current_setting('rls.status_event_id')::uuid, pg_temp.status_member(p_name),
    p_status::public.event_application_status, now() - interval '3 days', p_expires)
  returning id
$$;
create function pg_temp.status_is(p_email text, p_sent int, p_waiting int, p_failed int, p_case text)
returns void language plpgsql as $$
declare
  v_row record;
begin
  select * into v_row from public.event_email_status(current_setting('rls.status_event_id')::uuid) where email = p_email;
  if (v_row.sent, v_row.waiting, v_row.failed) is distinct from (p_sent, p_waiting, p_failed) then
    raise exception '% (%): expected % sent, % waiting, % failed, got %', p_case, p_email, p_sent, p_waiting, p_failed, v_row;
  end if;
end $$;

-- Applications.
do $$
declare
  v_event uuid := current_setting('rls.status_event_id')::uuid;
  v_id uuid;
begin
  if (select count(*) from public.event_email_status(v_event)) <> 8 then
    raise exception 'an email is missing from the status';
  end if;

  -- Rejected: one due with no record, one backfilled, one sent, one being
  -- sent, one whose route died, one out of attempts.
  perform pg_temp.status_application('due', 'rejected');
  insert into application_emails.deliveries (application_id, kind, key, sent_at, last_error_code)
  values (pg_temp.status_application('backfill', 'rejected'), 'rejected', 'rejected', now(), 'BACKFILL');
  insert into application_emails.deliveries (application_id, kind, key, sent_at, claimed_at, attempts)
  values (pg_temp.status_application('sent', 'rejected'), 'rejected', 'rejected', now(), now(), 1);
  insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
  values (pg_temp.status_application('sending', 'rejected'), 'rejected', 'rejected', now(), 5);
  insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
  values (pg_temp.status_application('stale', 'rejected'), 'rejected', 'rejected', now() - interval '1 hour', 1);
  insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
  values (pg_temp.status_application('exhausted', 'rejected'), 'rejected', 'rejected', now() - interval '1 hour', 5);
  if not exists (
    select 1 from application_emails.due_work(array[v_event]) due
    join application_emails.deliveries delivery using (application_id, kind, key)
    where delivery.claimed_at < now() - interval '30 minutes' and delivery.attempts = 1
  ) then
    raise exception 'the fixture''s key does not match the job''s';
  end if;
  perform pg_temp.status_is('rejected', 1, 3, 1, 'decisions');

  -- Waitlisted, then rejected before the first email went: superseded, not failed.
  v_id := pg_temp.status_application('superseded', 'rejected');
  insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
  values (v_id, 'waitlisted', 'waitlisted', now() - interval '1 hour', 1);
  perform pg_temp.status_is('waitlisted', 0, 0, 0, 'a superseded decision');
  perform pg_temp.status_is('rejected', 1, 4, 1, 'the decision that replaced it');

  -- An offer that ran out before its email could go.
  insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
  select pg_temp.status_application('expired', 'accepted', now() - interval '1 minute'), 'accepted', 'accepted', now() - interval '1 hour', 2;
  perform pg_temp.status_is('accepted', 0, 0, 1, 'an expired offer');

  -- "Received", still failing two days on.
  insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
  values (pg_temp.status_application('received', 'submitted'), 'received', 'received', now() - interval '2 days', 2);
  perform pg_temp.status_is('received', 0, 0, 1, 'a late received email');
  perform public.save_event_application_received(v_event, false, true);
  perform pg_temp.status_is('received', 0, 0, 0, 'one the switch stopped');
  -- It gave up before the switch, so it did fail.
  update application_emails.deliveries set attempts = 5 where kind = 'received'
    and application_id in (select id from public.event_applications where event_id = v_event);
  perform pg_temp.status_is('received', 0, 0, 1, 'one that had already failed');

  -- A deleted account's unsent email is nobody's failure.
  update public.user_info set deleted_at = now() where email = 'rls-status-exhausted@example.test';
  perform pg_temp.status_is('rejected', 1, 4, 0, 'a deleted account');
end $$;

-- Reminders.
do $$
declare
  v_event uuid := current_setting('rls.status_event_id')::uuid;
  v_ticket uuid;
begin
  insert into public.event_tickets (event_id, user_id, created_at)
  values (v_event, pg_temp.status_member('ticket'), now() - interval '2 days') returning id into v_ticket;
  perform pg_temp.status_is('event_reminder', 0, 1, 0, 'a due reminder');
  insert into event_reminders.sends (ticket_id, kind, claimed_at, attempts) values (v_ticket, '1d', now(), 1);
  perform pg_temp.status_is('event_reminder', 0, 1, 0, 'a reminder being sent');
  update event_reminders.sends set claimed_at = now() - interval '1 hour', attempts = 5 where ticket_id = v_ticket;
  perform pg_temp.status_is('event_reminder', 0, 0, 1, 'an exhausted reminder');

  update event_reminders.sends set attempts = 2 where ticket_id = v_ticket;
  update public.events set starts_at = now() + interval '11 hours' where id = v_event;
  perform pg_temp.status_is('event_reminder', 0, 0, 1, 'a reminder past its window');
  update public.events set reminder_schedule = '2h' where id = v_event;
  perform pg_temp.status_is('event_reminder', 0, 0, 0, 'a reminder switched off');
  update event_reminders.sends set sent_at = now() where ticket_id = v_ticket;
  perform pg_temp.status_is('event_reminder', 1, 0, 0, 'a sent reminder');
end $$;

-- Registrations and refunds.
do $$
declare
  v_event uuid := current_setting('rls.status_event_id')::uuid;
  v_id uuid;
begin
  insert into public.purchases (user_id, kind, event_id, status, amount_cents, currency, idempotency_key, fulfilled_at)
  values (pg_temp.status_member('buyer'), 'event_ticket', v_event, 'completed', 1000, 'CAD', 'rls-status', now())
  returning id into v_id;
  perform pg_temp.status_is('registration_confirmed', 0, 1, 0, 'a new registration');
  update public.purchases set fulfilled_at = timestamptz '2026-10-01 00:00:00+00' where id = v_id;
  perform pg_temp.status_is('registration_confirmed', 0, 0, 0, 'a purchase from before retries');
  update public.purchases set confirmation_email_attempts = 1 where id = v_id;
  perform pg_temp.status_is('registration_confirmed', 0, 0, 1, 'one that was tried and ran out of time');
  update public.purchases set refunded_cents = 1000, refunded_at = now() where id = v_id;
  perform pg_temp.status_is('registration_confirmed', 0, 0, 0, 'a fully refunded ticket');

  -- The refund itself has no record until the webhook means to email it.
  perform pg_temp.status_is('refund_issued', 0, 0, 0, 'an untracked refund');
  insert into public.purchase_refund_emails (square_refund_id, purchase_id, amount_cents, currency)
  values ('rls-status-refund', v_id, 1000, 'CAD');
  perform pg_temp.status_is('refund_issued', 0, 1, 0, 'a new refund');
  update public.purchase_refund_emails set created_at = now() - interval '4 days' where purchase_id = v_id;
  perform pg_temp.status_is('refund_issued', 0, 0, 1, 'a refund out of time');
  update public.purchase_refund_emails set email_sent_at = now() where purchase_id = v_id;
  perform pg_temp.status_is('refund_issued', 1, 0, 0, 'a sent refund');
end $$;

-- A switched-off email: its unsent ones stop, and switching it on again leaves
-- them behind, whether or not they had a record. Always-on ones can't be off.
do $$
declare
  v_event uuid := current_setting('rls.status_event_id')::uuid;
  v_message jsonb := (select coalesce(decision_messages -> 'rejected', 'null') from public.event_application_settings
    where event_id = current_setting('rls.status_event_id')::uuid);
  v_on jsonb := jsonb_build_object('enabled', true, 'message', v_message);
  v_email text;
  v_claim uuid;
begin
  select delivery.id into v_claim from application_emails.deliveries delivery
  join public.event_applications application on application.id = delivery.application_id
  where application.event_id = v_event and delivery.kind = 'rejected' and delivery.sent_at is null
    and delivery.claimed_at = now();
  if not public.claimed_email_still_on(v_claim) then raise exception 'a claimed email reads as off'; end if;
  update public.events set starts_at = now() + interval '20 hours' where id = v_event;

  if not public.save_event_email(v_event, 'rejected', false, null, v_message, v_on) then
    raise exception 'the switch was not saved';
  end if;
  if public.claimed_email_still_on(v_claim) then raise exception 'a claimed email still goes once off'; end if;
  if exists (select 1 from application_emails.due_work(array[v_event]) where kind = 'rejected') then
    raise exception 'an email is due while off';
  end if;
  perform public.save_event_email(v_event, 'rejected', true, null, v_message, v_on || '{"enabled": false}');
  if public.claimed_email_still_on(v_claim) then raise exception 'a claimed email goes after off and on'; end if;
  if exists (select 1 from application_emails.due_work(array[v_event]) where kind = 'rejected') then
    raise exception 'the backlog is due after switching on';
  end if;
  perform pg_temp.status_application('after', 'rejected');
  if (select count(*) from application_emails.due_work(array[v_event]) where kind = 'rejected') <> 1 then
    raise exception 'a new decision is not due after switching on';
  end if;

  foreach v_email in array array['accepted', 'registration_confirmed', 'refund_issued'] loop
    begin
      perform public.save_event_email(v_event, v_email, false, null, null, null);
      raise exception '% was switched off', v_email using errcode = 'XX000';
    exception when raise_exception then null;
    end;
    begin
      insert into public.event_email_settings (event_id, switched_off) values (v_event, array[v_email])
      on conflict (event_id) do update set switched_off = excluded.switched_off;
      raise exception '% was stored as off', v_email;
    exception when check_violation then null;
    end;
  end loop;
end $$;

-- A new event's reminder starts at a day before, whoever creates the row.
do $$
declare
  v_schedule text;
begin
  insert into public.events (name, slug, status) values ('RLS new event', 'rls-new-event', 'draft')
  returning reminder_schedule into v_schedule;
  if v_schedule <> '1d' then raise exception 'a new event''s reminder defaults to %', v_schedule; end if;
end $$;
