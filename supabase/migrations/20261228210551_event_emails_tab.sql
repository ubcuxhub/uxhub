-- The event manager's Emails tab (docs/event-emails.md; supabase/README.md,
-- "Event emails tab").
--
-- 1. `event_email_status`: how many of each of an event's emails were sent, are
--    waiting or failed. Counts only, never who. Nothing new is recorded: it
--    reads the records the senders keep, and what is due from the jobs' own
--    functions.
-- 2. `bulk_emails_used_today`: what the daily cap counts, without the lock the
--    jobs claim under. `bulk_email.allowance` now gets its count from the same
--    place.
-- 3. `save_event_decision_message` and `save_event_reminder_schedule`, which
--    refuse to overwrite a value that changed since the page loaded.
-- 4. The event builder stops saving both settings. Values that only an
--    unpublished working document holds move to where the jobs read them, and
--    a new event's `1d` reminder becomes the column's default.
--
-- Backward compatible: `save_admin_event_builder` still stores both settings
-- when they are sent, for the code serving while this deploys. The new code
-- never sends them.

-- 1. Status ---------------------------------------------------------------------

-- One row per email. `waiting` is what the jobs would claim now, plus what a
-- route is sending and, for receipts and refunds, what waits for its next try.
-- `failed` was tried or recorded, never sent, and won't be tried again: out of
-- attempts, or too late. Deleted accounts count only in `sent`.
create function public.event_email_status(p_event_id uuid)
returns table (email text, sent integer, waiting integer, failed integer)
language sql stable security definer set search_path = '' as $$
  with event as (
    select e.id, e.canceled_at, e.starts_at, e.reminder_schedule,
      coalesce(coalesce(e.ends_at, e.starts_at) <= now(), false) as ended
    from public.events e
    where e.id = p_event_id
  ), application_due as (
    select due.application_id, due.kind, due.key
    from application_emails.due_work(array[p_event_id]) due
  ), reminder_due as (
    select due.ticket_id, due.kind
    from event_reminders.due_work(array[p_event_id]) due
  ), outcomes (email, outcome) as (
    select kind, 'waiting' from application_due
    union all
    select delivery.kind,
      case
        when delivery.sent_at is not null then 'sent'
        when delivery.claimed_at > now() - interval '15 minutes' then 'waiting'
        when applicant.deleted_at is not null or exists (
          select 1 from application_due due
          where due.application_id = delivery.application_id
            and due.kind = delivery.kind and due.key = delivery.key
        ) then null
        when delivery.attempts >= 5 then 'failed'
        when event.canceled_at is not null then null
        -- Too late, unless a new decision, a new deadline or a ticket made the
        -- email pointless first.
        when delivery.kind = 'received' then
          case when event.ended
            or application.submitted_at <= now() - interval '2 days'
            or not application_emails.reads_as_submitted(application)
          then 'failed' end
        when exists (
          select 1 from public.event_tickets ticket
          where ticket.event_id = application.event_id and ticket.user_id = application.user_id
        ) then null
        when (event.ended or application.offer_expires_at <= now()) and (
          delivery.kind = application.status::text
          or (delivery.kind = 'offer_reminder' and application.status = 'accepted'
            and delivery.key = application_emails.deadline_key(application.offer_expires_at))
        ) then 'failed'
      end
    from event
    join public.event_applications application on application.event_id = event.id
    join public.user_info applicant on applicant.id = application.user_id
    join application_emails.deliveries delivery on delivery.application_id = application.id
    -- The backfill marked decisions sent that nobody was emailed.
    where delivery.last_error_code is distinct from 'BACKFILL'
    union all
    select 'event_reminder', 'waiting' from reminder_due
    union all
    select 'event_reminder',
      case
        when send.sent_at is not null then 'sent'
        when send.claimed_at > now() - interval '15 minutes' then 'waiting'
        when holder.deleted_at is not null or exists (
          select 1 from reminder_due due where due.ticket_id = send.ticket_id and due.kind = send.kind
        ) then null
        when send.attempts >= 5 then 'failed'
        -- Too late, by event_reminders.due_work's windows, unless it was
        -- switched off.
        when event.canceled_at is null
          and event.reminder_schedule in (send.kind, 'both')
          and now() >= event.starts_at - case send.kind when '1d' then interval '12 hours' else interval '0' end
        then 'failed'
      end
    from event
    join public.event_tickets ticket on ticket.event_id = event.id
    join public.user_info holder on holder.id = ticket.user_id
    join event_reminders.sends send on send.ticket_id = ticket.id
    union all
    select 'registration_confirmed',
      case
        when purchase.confirmation_email_sent_at is not null then 'sent'
        when buyer.deleted_at is not null
          or purchase.status <> 'completed' or purchase.fulfilled_at is null then null
        when purchase.confirmation_email_attempted_at > now() - interval '15 minutes' then 'waiting'
        -- The retry job's own rule, with its waits (the first ten minutes, the
        -- backoff after a failure) taken as over.
        when purchase_receipts.is_due(jsonb_populate_record(purchase, jsonb_build_object(
          'fulfilled_at', least(purchase.fulfilled_at, now() - interval '10 minutes'),
          'confirmation_email_attempted_at', null,
          'confirmation_email_retry_at', null
        ))) then 'waiting'
        -- A ticket refunded in full gets no receipt.
        when purchase.amount_cents > 0 and purchase.refunded_cents >= purchase.amount_cents then null
        -- Before the retry job shipped, a missing receipt left no reason: some
        -- purchases are older than the email.
        when purchase.confirmation_email_attempts > 0
          or purchase.fulfilled_at >= timestamptz '2026-12-28 00:00:00+00' then 'failed'
      end
    from public.purchases purchase
    join public.user_info buyer on buyer.id = purchase.user_id
    where purchase.event_id = p_event_id and purchase.kind = 'event_ticket'
    union all
    -- A refund has a row only once the webhook means to email it.
    select 'refund_issued',
      case
        when refund.email_sent_at is not null then 'sent'
        when buyer.deleted_at is not null then null
        when refund.email_attempted_at > now() - interval '15 minutes' then 'waiting'
        when refund_emails.is_due(jsonb_populate_record(refund, jsonb_build_object(
          'created_at', least(refund.created_at, now() - interval '10 minutes'),
          'email_attempted_at', null,
          'email_retry_at', null
        ))) then 'waiting'
        else 'failed'
      end
    from public.purchase_refund_emails refund
    join public.purchases purchase on purchase.id = refund.purchase_id
    join public.user_info buyer on buyer.id = purchase.user_id
    where purchase.event_id = p_event_id and purchase.kind = 'event_ticket'
  )
  select listed.email,
    count(*) filter (where outcomes.outcome = 'sent')::integer,
    count(*) filter (where outcomes.outcome = 'waiting')::integer,
    count(*) filter (where outcomes.outcome = 'failed')::integer
  from unnest(array['received', 'accepted', 'waitlisted', 'rejected', 'offer_reminder',
    'registration_confirmed', 'event_reminder', 'refund_issued']) listed (email)
  left join outcomes on outcomes.email = listed.email
  group by listed.email;
$$;

revoke all on function public.event_email_status(uuid) from public, anon, authenticated;
grant execute on function public.event_email_status(uuid) to service_role;

-- 2. Today's usage ----------------------------------------------------------------

-- The bulk emails sent since midnight UTC, plus those a route is sending now (a
-- claim older than 15 minutes is retried, not in flight). p_event_ids narrows
-- it, for tests.
create function bulk_email.used_today(p_event_ids uuid[])
returns integer
language sql stable security definer set search_path = '' as $$
  select (
    (
      select count(*)
      from application_emails.deliveries delivery
      join public.event_applications application on application.id = delivery.application_id
      where (p_event_ids is null or application.event_id = any (p_event_ids))
        and (
          -- The backfill marked rows sent without sending them.
          (delivery.sent_at >= day.start and delivery.last_error_code is distinct from 'BACKFILL')
          or (delivery.sent_at is null and delivery.claimed_at > now() - interval '15 minutes')
        )
    ) + (
      select count(*)
      from event_reminders.sends send
      join public.event_tickets ticket on ticket.id = send.ticket_id
      where (p_event_ids is null or ticket.event_id = any (p_event_ids))
        and (
          send.sent_at >= day.start
          or (send.sent_at is null and send.claimed_at > now() - interval '15 minutes')
        )
    )
  )::integer
  from (select date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' as start) day;
$$;

-- As 20261228025950 defined it, with the count moved to `used_today`.
create or replace function bulk_email.allowance(p_limit integer, p_daily_cap integer, p_event_ids uuid[])
returns integer
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('bulk_email.daily_cap', 0));
  if p_daily_cap is null then
    return p_limit;
  end if;

  -- A new statement, so it sees what the previous lock holder committed.
  return least(p_limit, greatest(p_daily_cap - bulk_email.used_today(p_event_ids), 0));
end;
$$;

revoke all on all functions in schema bulk_email from public, anon, authenticated, service_role;

create function public.bulk_emails_used_today()
returns integer
language sql stable security definer set search_path = '' as $$
  select bulk_email.used_today(null);
$$;

revoke all on function public.bulk_emails_used_today() from public, anon, authenticated;
grant execute on function public.bulk_emails_used_today() to service_role;

-- 3. Saving -----------------------------------------------------------------------

-- Both return whether the value is stored: false when what was stored is no
-- longer what the page loaded, and nothing changes. Saving what is already
-- there succeeds, so a retry after a lost response does too. The app checks the
-- value itself first.

create function public.save_event_decision_message(
  p_event_id uuid,
  p_kind text,
  p_message jsonb,
  p_expected jsonb
)
returns boolean
language plpgsql set search_path = '' as $$
declare
  v_event public.events;
  v_messages jsonb;
begin
  if p_kind is null or p_kind not in ('accepted', 'waitlisted', 'rejected') then
    raise exception 'Unknown decision email.';
  end if;
  select * into v_event from public.events where id = p_event_id for update;
  if not found then raise exception 'Event not found.' using hint = 'EVENT_NOT_FOUND'; end if;
  if v_event.canceled_at is not null or public.event_has_ended(v_event) then
    raise exception 'This event’s emails can no longer be changed.' using hint = 'EVENT_HISTORY_LOCKED';
  end if;

  insert into public.event_application_settings (event_id) values (p_event_id)
  on conflict (event_id) do nothing;
  select decision_messages into v_messages
  from public.event_application_settings where event_id = p_event_id for update;
  if coalesce(v_messages -> p_kind, 'null'::jsonb) = coalesce(p_message, 'null'::jsonb) then
    return true;
  end if;
  if coalesce(v_messages -> p_kind, 'null'::jsonb) <> coalesce(p_expected, 'null'::jsonb) then
    return false;
  end if;

  update public.event_application_settings
  set decision_messages = v_messages || jsonb_build_object(p_kind, coalesce(p_message, 'null'::jsonb))
  where event_id = p_event_id;
  return true;
end;
$$;

create function public.save_event_reminder_schedule(p_event_id uuid, p_schedule text, p_expected text)
returns boolean
language plpgsql set search_path = '' as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events where id = p_event_id for update;
  if not found then raise exception 'Event not found.' using hint = 'EVENT_NOT_FOUND'; end if;
  if v_event.canceled_at is not null or public.event_has_ended(v_event) then
    raise exception 'This event’s emails can no longer be changed.' using hint = 'EVENT_HISTORY_LOCKED';
  end if;
  if v_event.reminder_schedule = p_schedule then return true; end if;
  if v_event.reminder_schedule is distinct from p_expected then return false; end if;
  update public.events set reminder_schedule = p_schedule where id = p_event_id;
  return true;
end;
$$;

revoke all on function public.save_event_decision_message(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_event_reminder_schedule(uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_event_decision_message(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.save_event_reminder_schedule(uuid, text, text) to service_role;

-- 4. Moving out of the builder ------------------------------------------------------

-- What the builder started a new event at. Existing events keep their value.
alter table public.events alter column reminder_schedule set default '1d';

-- A draft saved but never applied keeps both settings only in its working
-- document, which the builder would have copied over when publishing it. The
-- document wins, as it would have then, except that one with no messages never
-- clears stored ones. A document saved before a setting existed doesn't have
-- it, and changes nothing.
update public.events event
set reminder_schedule = event.working_document #>> '{formState,reminder_schedule}'
where event.status = 'draft'
  and event.publish_at is null
  and event.working_document #>> '{formState,reminder_schedule}' in ('off', '1d', '2h', 'both')
  and event.reminder_schedule <> event.working_document #>> '{formState,reminder_schedule}';

insert into public.event_application_settings as settings (event_id, decision_messages)
select event.id, event.working_document #> '{formState,decision_messages}'
from public.events event
where event.status = 'draft'
  and event.publish_at is null
  and jsonb_typeof(event.working_document #> '{formState,decision_messages}') = 'object'
  and jsonb_path_exists(event.working_document, '$.formState.decision_messages.* ? (@ != null)')
on conflict (event_id) do update set decision_messages = excluded.decision_messages
where settings.decision_messages <> excluded.decision_messages;
