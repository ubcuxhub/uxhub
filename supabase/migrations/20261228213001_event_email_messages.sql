-- More control in the event manager's Emails tab (docs/event-emails.md, step 2;
-- supabase/README.md, "Event emails tab").
--
-- 1. `event_email_settings`: an event's messages for the emails that aren't
--    decisions, and whether "Application received" goes out. No row means no
--    messages and on, as before. Only the service role reads it, and only the
--    two functions in part 4 write it.
-- 2. While "Application received" is off, a submit records nothing and the job
--    leaves waiting ones alone. Only recorded emails are ever sent, so turning
--    it on again doesn't email people who applied while it was off.
-- 3. The claims return each email's message. Two of them gain a column, which
--    needs a drop, so their grants are repeated.
-- 4. Saving, with the version check and lock step 1's functions have.
-- 5. `event_email_status` doesn't count an email the switch stopped.
--
-- Backward compatible: arguments are unchanged, and the code serving while
-- this deploys ignores the new columns and any message for these emails.

-- 1. Settings -----------------------------------------------------------------------

create table public.event_email_settings (
  event_id uuid primary key references public.events (id) on delete cascade,
  -- Keyed by email, in the format of event_application_settings.decision_messages.
  messages jsonb not null default '{}'::jsonb check (jsonb_typeof(messages) = 'object'),
  application_received_enabled boolean not null default true
);

alter table public.event_email_settings enable row level security;
revoke all on public.event_email_settings from public, anon, authenticated, service_role;
grant select on public.event_email_settings to service_role;

-- 2. The "Application received" switch ----------------------------------------------

create function application_emails.received_enabled(p_event_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select settings.application_received_enabled
     from public.event_email_settings settings where settings.event_id = p_event_id),
    true);
$$;

revoke all on function application_emails.received_enabled(uuid) from public, anon, authenticated, service_role;

-- As 20261228204440 defined it, plus the switch.
create or replace function application_emails.due_work(p_event_ids uuid[] default null)
returns table (application_id uuid, kind text, key text)
language sql stable security definer set search_path = '' as $$
  select application.id, work.kind, work.key
  from public.event_applications application
  join public.events event on event.id = application.event_id
  join public.user_info applicant on applicant.id = application.user_id
  cross join lateral (
    -- The decision, once released. An offer that expired before we sent it
    -- would only tell them about a spot that's gone.
    select application.status::text, application.status::text
    where application.status in ('accepted', 'waitlisted', 'rejected')
      and (application.status <> 'accepted' or application.offer_expires_at > now())
    union all
    -- A day before the deadline, unless the acceptance itself went out inside
    -- that day (it names the deadline).
    select 'offer_reminder', application_emails.deadline_key(application.offer_expires_at)
    where application.status = 'accepted'
      and application.offer_expires_at > now()
      and application.offer_expires_at <= now() + interval '24 hours'
      and exists (
        select 1 from application_emails.deliveries accepted
        where accepted.application_id = application.id
          and accepted.kind = 'accepted'
          and accepted.key = 'accepted'
          and accepted.sent_at is not null
          and accepted.sent_at <= application.offer_expires_at - interval '24 hours'
      )
    union all
    -- "Application received", only where the submit recorded it and it hasn't
    -- gone out. Too late after two days.
    select received.kind, received.key
    from application_emails.deliveries received
    where received.application_id = application.id
      and received.kind = 'received'
      and received.sent_at is null
      and application.submitted_at > now() - interval '2 days'
  ) work (kind, key)
  where (p_event_ids is null or application.event_id = any (p_event_ids))
    and event.requires_application
    -- A draft only for staff, who are the only ones who can open its page.
    and (
      event.status = 'active'
      or (
        event.status = 'draft'
        and applicant.role_access in ('admin'::public.role_access_enum, 'manager'::public.role_access_enum)
      )
    )
    and event.canceled_at is null
    and coalesce(event.ends_at, event.starts_at, 'infinity'::timestamptz) > now()
    and applicant.deleted_at is null
    and case work.kind
      when 'received' then application_emails.reads_as_submitted(application)
        and application_emails.received_enabled(application.event_id)
      else public.application_decisions_released(application.event_id)
    end
    and not exists (
      select 1 from public.event_tickets ticket
      where ticket.event_id = application.event_id
        and ticket.user_id = application.user_id
    )
    and not exists (
      select 1 from application_emails.deliveries delivery
      where delivery.application_id = application.id
        and delivery.kind = work.kind
        and delivery.key = work.key
        and (
          delivery.sent_at is not null
          or delivery.attempts >= 5
          or delivery.claimed_at > now() - interval '15 minutes'
        )
    );
$$;

revoke all on function application_emails.due_work(uuid[]) from public, anon, authenticated, service_role;

-- 3. Claiming -------------------------------------------------------------------------

-- As 20261228204440 defined it, plus the switch and the message.
drop function public.claim_received_application_email(uuid);

create function public.claim_received_application_email(p_application_id uuid)
returns table (delivery_id uuid, decisions_release_at timestamptz, message jsonb)
language sql security definer set search_path = '' as $$
  with claimed as (
    insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
    select application.id, 'received', 'received', now(), 1
    from public.event_applications application
    where application.id = p_application_id
      and application.submitted_at > now() - interval '2 days'
      and application_emails.reads_as_submitted(application)
      and application_emails.received_enabled(application.event_id)
    on conflict (application_id, kind, key) do nothing
    returning id, application_id
  )
  select claimed.id,
    case when settings.decisions_release_at > now() then settings.decisions_release_at end,
    nullif(email_settings.messages -> 'received', 'null'::jsonb)
  from claimed
  join public.event_applications application on application.id = claimed.application_id
  left join public.event_application_settings settings on settings.event_id = application.event_id
  left join public.event_email_settings email_settings on email_settings.event_id = application.event_id;
$$;

revoke all on function public.claim_received_application_email(uuid) from public, anon, authenticated;
grant execute on function public.claim_received_application_email(uuid) to service_role;

-- As 20261228204440 defined it, but `decision_message` now carries the message
-- of the received and offer reminder emails too.
create or replace function public.claim_application_emails(
  p_limit integer default 25,
  p_event_ids uuid[] default null,
  p_daily_cap integer default null
)
returns table (
  delivery_id      uuid,
  kind             text,
  attempts         integer,
  application_id   uuid,
  event_id         uuid,
  email            text,
  first_name       text,
  event_name       text,
  event_slug       text,
  offer_expires_at timestamptz,
  starts_at        timestamptz,
  ends_at          timestamptz,
  decision_message jsonb,
  decisions_release_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  -- Takes the lock both claim functions share, so the count below it holds
  -- until this claim commits.
  v_limit integer := bulk_email.allowance(
    greatest(least(coalesce(p_limit, 25), 100), 0), p_daily_cap, p_event_ids);
begin
  return query
  with picked as (
    select due.application_id, due.kind, due.key
    from application_emails.due_work(p_event_ids) due
    join public.event_applications application on application.id = due.application_id
    where due.kind = application.status::text
       or (
         due.kind = 'offer_reminder'
         and application.status = 'accepted'
         and due.key = application_emails.deadline_key(application.offer_expires_at)
       )
       or (due.kind = 'received' and application_emails.reads_as_submitted(application))
    order by
      case due.kind
        when 'offer_reminder' then 0
        when 'accepted' then 1
        when 'waitlisted' then 2
        when 'rejected' then 3
        else 4
      end,
      application.submitted_at nulls last, application.id
    limit v_limit
    for update of application skip locked
  ), claimed as (
    insert into application_emails.deliveries as delivery
      (application_id, kind, key, claimed_at, attempts)
    select picked.application_id, picked.kind, picked.key, now(), 1
    from picked
    on conflict (application_id, kind, key) do update
      set claimed_at = now(), attempts = delivery.attempts + 1
      where delivery.sent_at is null
        and delivery.attempts < 5
        and (delivery.claimed_at is null or delivery.claimed_at <= now() - interval '15 minutes')
    returning delivery.id, delivery.application_id, delivery.kind, delivery.attempts
  )
  select
    claimed.id,
    claimed.kind,
    claimed.attempts,
    application.id,
    event.id,
    applicant.email,
    applicant.first_name,
    event.name,
    event.slug,
    -- Not for a received email: the decision may still be hidden.
    case when claimed.kind <> 'received' then application.offer_expires_at end,
    event.starts_at,
    event.ends_at,
    -- Decisions keep their messages in the application settings; the other
    -- emails' are in event_email_settings. No kind is a key in both.
    nullif(
      case when claimed.kind in ('received', 'offer_reminder')
        then email_settings.messages -> claimed.kind
        else settings.decision_messages -> claimed.kind
      end, 'null'::jsonb),
    case when claimed.kind = 'received' and settings.decisions_release_at > now()
      then settings.decisions_release_at end
  from claimed
  join public.event_applications application on application.id = claimed.application_id
  join public.events event on event.id = application.event_id
  join public.user_info applicant on applicant.id = application.user_id
  left join public.event_application_settings settings on settings.event_id = event.id
  left join public.event_email_settings email_settings on email_settings.event_id = event.id;
end;
$$;

revoke all on function public.claim_application_emails(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.claim_application_emails(integer, uuid[], integer) to service_role;

-- As 20261228025950 defined it, plus the message.
drop function public.claim_event_reminders(integer, uuid[], integer);

create function public.claim_event_reminders(
  p_limit integer default 25,
  p_event_ids uuid[] default null,
  p_daily_cap integer default null
)
returns table (
  send_id     uuid,
  kind        text,
  attempts    integer,
  ticket_id   uuid,
  event_id    uuid,
  email       text,
  first_name  text,
  event_name  text,
  event_slug  text,
  starts_at   timestamptz,
  ends_at     timestamptz,
  location    jsonb,
  message     jsonb
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  -- Takes the lock both claim functions share, so the count below it holds
  -- until this claim commits.
  v_limit integer := bulk_email.allowance(
    greatest(least(coalesce(p_limit, 25), 100), 0), p_daily_cap, p_event_ids);
begin
  return query
  with picked as (
    select due.ticket_id, due.kind
    from event_reminders.due_work(p_event_ids) due
    join public.event_tickets ticket on ticket.id = due.ticket_id
    order by (due.kind = '2h') desc, ticket.created_at, ticket.id
    limit v_limit
    for update of ticket skip locked
  ), claimed as (
    insert into event_reminders.sends as send (ticket_id, kind, claimed_at, attempts)
    select picked.ticket_id, picked.kind, now(), 1
    from picked
    on conflict (ticket_id, kind) do update
      set claimed_at = now(), attempts = send.attempts + 1
      where send.sent_at is null
        and send.attempts < 5
        and (send.claimed_at is null or send.claimed_at <= now() - interval '15 minutes')
    returning send.id, send.ticket_id, send.kind, send.attempts
  )
  select
    claimed.id,
    claimed.kind,
    claimed.attempts,
    ticket.id,
    event.id,
    holder.email,
    holder.first_name,
    event.name,
    event.slug,
    event.starts_at,
    event.ends_at,
    event_reminders.ticket_location(event.id),
    -- One message for both reminders.
    nullif(settings.messages -> 'event_reminder', 'null'::jsonb)
  from claimed
  join public.event_tickets ticket on ticket.id = claimed.ticket_id
  join public.events event on event.id = ticket.event_id
  join public.user_info holder on holder.id = ticket.user_id
  left join public.event_email_settings settings on settings.event_id = event.id;
end;
$$;

revoke all on function public.claim_event_reminders(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.claim_event_reminders(integer, uuid[], integer) to service_role;

-- 4. Saving ---------------------------------------------------------------------------

-- Locks an event whose emails are about to change, and refuses one that is over.
create function application_emails.lock_event_settings(p_event_id uuid)
returns public.event_email_settings
language plpgsql security definer set search_path = '' as $$
declare
  v_event public.events;
  v_settings public.event_email_settings;
begin
  select * into v_event from public.events where id = p_event_id for update;
  if not found then raise exception 'Event not found.' using hint = 'EVENT_NOT_FOUND'; end if;
  if v_event.canceled_at is not null or public.event_has_ended(v_event) then
    raise exception 'This event’s emails can no longer be changed.' using hint = 'EVENT_HISTORY_LOCKED';
  end if;
  insert into public.event_email_settings (event_id) values (p_event_id)
  on conflict (event_id) do nothing;
  select * into v_settings from public.event_email_settings where event_id = p_event_id;
  return v_settings;
end;
$$;

revoke all on function application_emails.lock_event_settings(uuid) from public, anon, authenticated, service_role;

-- Both return as save_event_decision_message does: false when the stored value
-- is no longer the one the page loaded.
create function public.save_event_email_message(
  p_event_id uuid,
  p_email text,
  p_message jsonb,
  p_expected jsonb
)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_messages jsonb;
  v_stored jsonb;
begin
  if p_email is null or p_email not in ('received', 'offer_reminder', 'registration_confirmed', 'event_reminder') then
    raise exception 'Unknown email.';
  end if;
  v_messages := (application_emails.lock_event_settings(p_event_id)).messages;
  v_stored := coalesce(v_messages -> p_email, 'null'::jsonb);
  if v_stored = coalesce(p_message, 'null'::jsonb) then return true; end if;
  if v_stored <> coalesce(p_expected, 'null'::jsonb) then return false; end if;
  update public.event_email_settings
  set messages = v_messages || jsonb_build_object(p_email, coalesce(p_message, 'null'::jsonb))
  where event_id = p_event_id;
  return true;
end;
$$;

create function public.save_event_application_received(p_event_id uuid, p_enabled boolean, p_expected boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_stored boolean;
begin
  if p_enabled is null then raise exception 'Unknown setting.'; end if;
  v_stored := (application_emails.lock_event_settings(p_event_id)).application_received_enabled;
  if v_stored = p_enabled then return true; end if;
  if v_stored is distinct from p_expected then return false; end if;
  update public.event_email_settings set application_received_enabled = p_enabled where event_id = p_event_id;
  return true;
end;
$$;

revoke all on function public.save_event_email_message(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.save_event_application_received(uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.save_event_email_message(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.save_event_application_received(uuid, boolean, boolean) to service_role;

-- 5. Status ---------------------------------------------------------------------------

-- As 20261228210551 defined it, plus the switch.
create or replace function public.event_email_status(p_event_id uuid)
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
          -- Switched off, so stopped on purpose.
          case when not application_emails.received_enabled(event.id) then null
            when event.ended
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
