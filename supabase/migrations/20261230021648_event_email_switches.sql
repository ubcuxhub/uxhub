-- On/off switches for more of an event's emails, and more reminder times
-- (docs/event-emails.md; supabase/README.md, "Event emails tab").
--
-- 1. `event_email_settings` lists the emails an event switched off, and holds
--    its reminder times and since when each applies.
-- 2. `event_reminder_choice`: an event's reminders. `events.reminder_schedule`
--    stays for older code, kept in step both ways.
-- 3. An email switched on again sends only what becomes due from then on. For
--    applications, the backlog is marked `skipped_at`; for reminders, a time
--    that passed before it was ticked or switched on isn't sent.
-- 4. The jobs' due and claim functions follow all this, and
--    `event_email_status` counts from them.
-- 5. `claimed_email_still_on`, which the routes ask right before each send.
-- 6. `save_event_email`: the switch, times and message of one email, at once.
--
-- Backward compatible: the code now in production keeps every function and
-- column it uses. `claim_event_reminders` returns only the times that code
-- knows unless it is asked for the others.

-- 1. Settings -----------------------------------------------------------------------

alter table public.event_email_settings
  -- Only these can be off. Accepted, registration and refund emails always go.
  add column switched_off text[] not null default '{}'
    constraint event_email_settings_switched_off_check check (
      switched_off <@ array['received', 'waitlisted', 'rejected', 'offer_reminder', 'event_reminder']),
  -- Null until chosen here: events.reminder_schedule says it all. Kept while
  -- reminders are off.
  add column reminder_times text[]
    constraint event_email_settings_reminder_times_check check (
      reminder_times <@ array['1w', '3d', '1d', '2h'] and cardinality(reminder_times) > 0),
  -- When each time was ticked, or reminders switched on, whichever is later.
  -- No entry: from the start.
  add column reminders_since jsonb not null default '{}'::jsonb
    constraint event_email_settings_reminders_since_check check (jsonb_typeof(reminders_since) = 'object');

update public.event_email_settings set switched_off = array['received'] where not application_received_enabled;

-- Older code reads this column, so it follows `switched_off`.
alter table public.event_email_settings drop column application_received_enabled;
alter table public.event_email_settings
  add column application_received_enabled boolean not null
    generated always as (not ('received' = any (switched_off))) stored;

create function application_emails.switched_on(p_event_id uuid, p_email text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.event_email_settings settings
    where settings.event_id = p_event_id and p_email = any (settings.switched_off)
  );
$$;

revoke all on function application_emails.switched_on(uuid, text) from public, anon, authenticated, service_role;

-- Due while its email was switched off, so never sent.
alter table application_emails.deliveries add column skipped_at timestamptz;

-- 2. Reminder times -------------------------------------------------------------------

alter table event_reminders.sends
  drop constraint sends_kind_check,
  add constraint sends_kind_check check (kind in ('1w', '3d', '1d', '2h'));

comment on column public.events.reminder_schedule is
  'For older code: the 1d and 2h part of the event''s reminder choice (public.event_reminder_choice). Writing it replaces the choice.';

-- Each time: how long before the start it goes out, and until when it still
-- may. The daily cap can hold the first two a whole day, so they get longer.
create function event_reminders.kinds()
returns table (kind text, lead_time interval, stale_before interval)
language sql immutable set search_path = '' as $$
  values ('1w', interval '168 hours', interval '120 hours'),
         ('3d', interval '72 hours', interval '36 hours'),
         ('1d', interval '24 hours', interval '12 hours'),
         ('2h', interval '2 hours', interval '0 hours');
$$;

create function public.event_reminder_choice(p_event_id uuid)
returns table (enabled boolean, times text[], since jsonb)
language sql stable security definer set search_path = '' as $$
  select
    case when settings.reminder_times is null then event.reminder_schedule <> 'off'
      else not ('event_reminder' = any (settings.switched_off)) end,
    coalesce(settings.reminder_times, case event.reminder_schedule
      when '2h' then array['2h'] when 'both' then array['1d', '2h'] else array['1d'] end),
    coalesce(settings.reminders_since, '{}'::jsonb)
  from public.events event
  left join public.event_email_settings settings on settings.event_id = event.id
  where event.id = p_event_id;
$$;

revoke all on function public.event_reminder_choice(uuid) from public, anon, authenticated;
grant execute on function public.event_reminder_choice(uuid) to service_role;

-- The reminders the event sends: none while off, and not those whose send time
-- had passed when they were chosen.
create function event_reminders.wanted(p_event_id uuid)
returns table (kind text, send_at timestamptz, stale_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select kinds.kind, event.starts_at - kinds.lead_time, event.starts_at - kinds.stale_before
  from public.events event
  cross join lateral public.event_reminder_choice(event.id) choice
  join event_reminders.kinds() kinds on kinds.kind = any (choice.times)
  where event.id = p_event_id
    and choice.enabled
    and event.starts_at is not null
    and (
      choice.since ->> kinds.kind is null
      or event.starts_at - kinds.lead_time > (choice.since ->> kinds.kind)::timestamptz
    );
$$;

create function event_reminders.legacy_schedule(p_enabled boolean, p_times text[])
returns text
language sql immutable set search_path = '' as $$
  select case
    when not p_enabled then 'off'
    when p_times @> array['1d', '2h'] then 'both'
    when '1d' = any (p_times) then '1d'
    when '2h' = any (p_times) then '2h'
    else 'off'
  end;
$$;

-- Stores the choice. A time that was already on keeps its `since`.
create function event_reminders.set_choice(p_event_id uuid, p_enabled boolean, p_times text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old record;
  v_times text[] := array(
    select kinds.kind from event_reminders.kinds() kinds
    where kinds.kind = any (p_times) order by kinds.lead_time desc);
  v_since jsonb := '{}'::jsonb;
begin
  select * into v_old from public.event_reminder_choice(p_event_id);
  if p_enabled then
    select coalesce(jsonb_object_agg(chosen.kind,
      case when v_old.enabled and chosen.kind = any (v_old.times)
        then v_old.since -> chosen.kind else to_jsonb(clock_timestamp()) end
    ) filter (where not (v_old.enabled and chosen.kind = any (v_old.times)) or v_old.since ? chosen.kind), '{}'::jsonb)
    into v_since
    from unnest(v_times) chosen (kind);
  end if;

  insert into public.event_email_settings as settings (event_id, switched_off, reminder_times, reminders_since)
  values (p_event_id, case when p_enabled then '{}'::text[] else array['event_reminder'] end, v_times, v_since)
  on conflict (event_id) do update
    set switched_off = array_remove(settings.switched_off, 'event_reminder') || excluded.switched_off,
        reminder_times = excluded.reminder_times,
        reminders_since = excluded.reminders_since;
end;
$$;

-- Older code writes events.reminder_schedule. That replaces the choice, unless
-- it only repeats it, as save_event_email does. The row still reads as before
-- the update here, so an event with no choice stored compares with its old one.
create function event_reminders.follow_legacy_schedule()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old record;
begin
  select * into v_old from public.event_reminder_choice(new.id);
  if event_reminders.legacy_schedule(v_old.enabled, v_old.times) <> new.reminder_schedule then
    perform event_reminders.set_choice(new.id, new.reminder_schedule <> 'off',
      case new.reminder_schedule when '1d' then array['1d'] when '2h' then array['2h']
        when 'both' then array['1d', '2h'] else v_old.times end);
  end if;
  return new;
end;
$$;

create trigger follow_legacy_reminder_schedule
  before update of reminder_schedule on public.events
  for each row
  -- An unknown value is left for the column's own check to refuse.
  when (new.reminder_schedule is distinct from old.reminder_schedule
    and new.reminder_schedule in ('off', '1d', '2h', 'both'))
  execute function event_reminders.follow_legacy_schedule();

-- As 20261228025950 defined it, with the times from `wanted`.
create or replace function event_reminders.due_work(p_event_ids uuid[] default null)
returns table (ticket_id uuid, kind text)
language sql stable security definer set search_path = '' as $$
  select ticket.id, reminder.kind
  from public.events event
  cross join lateral event_reminders.wanted(event.id) reminder
  join public.event_tickets ticket on ticket.event_id = event.id
  join public.user_info holder on holder.id = ticket.user_id
  where (p_event_ids is null or event.id = any (p_event_ids))
    and event.status = 'active'
    and event.canceled_at is null
    and event.starts_at > now()
    and now() >= reminder.send_at
    and now() < reminder.stale_at
    -- Registered after the send time: this reminder isn't theirs.
    and ticket.created_at <= reminder.send_at
    and holder.deleted_at is null
    -- A refund normally takes the ticket back; a checked-in ticket is kept.
    and not exists (
      select 1 from public.purchases purchase
      where purchase.id = ticket.purchase_id
        and purchase.amount_cents > 0
        and purchase.refunded_cents >= purchase.amount_cents
    )
    and not exists (
      select 1 from event_reminders.sends send
      where send.ticket_id = ticket.id
        and send.kind = reminder.kind
        and (
          send.sent_at is not null
          or send.attempts >= 5
          or send.claimed_at > now() - interval '15 minutes'
        )
    );
$$;

revoke all on all functions in schema event_reminders from public, anon, authenticated, service_role;

-- As 20261228213001 defined it, plus `p_kinds`, soonest event first. A route
-- that doesn't know a time would claim it and never send it, so the default is
-- what older code knows. A new argument needs a drop, so the grants are repeated.
drop function public.claim_event_reminders(integer, uuid[], integer);

create function public.claim_event_reminders(
  p_limit integer default 25,
  p_event_ids uuid[] default null,
  p_daily_cap integer default null,
  p_kinds text[] default array['1d', '2h']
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
    join public.events event on event.id = ticket.event_id
    where due.kind = any (p_kinds)
    order by event.starts_at, ticket.created_at, ticket.id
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
    -- One message for every reminder.
    nullif(settings.messages -> 'event_reminder', 'null'::jsonb)
  from claimed
  join public.event_tickets ticket on ticket.id = claimed.ticket_id
  join public.events event on event.id = ticket.event_id
  join public.user_info holder on holder.id = ticket.user_id
  left join public.event_email_settings settings on settings.event_id = event.id;
end;
$$;

revoke all on function public.claim_event_reminders(integer, uuid[], integer, text[]) from public, anon, authenticated;
grant execute on function public.claim_event_reminders(integer, uuid[], integer, text[]) to service_role;

-- 3. Application emails ---------------------------------------------------------------

-- As 20261228213001 defined it, but any of these emails can be off, and one
-- skipped stays unsent.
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
    and application_emails.switched_on(application.event_id, work.kind)
    and case work.kind
      when 'received' then application_emails.reads_as_submitted(application)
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
          or delivery.skipped_at is not null
          or delivery.attempts >= 5
          or delivery.claimed_at > now() - interval '15 minutes'
        )
    );
$$;

revoke all on function application_emails.due_work(uuid[]) from public, anon, authenticated, service_role;

-- As 20261228213001 defined it, reading `switched_off`.
create or replace function public.claim_received_application_email(p_application_id uuid)
returns table (delivery_id uuid, decisions_release_at timestamptz, message jsonb)
language sql security definer set search_path = '' as $$
  with claimed as (
    insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
    select application.id, 'received', 'received', now(), 1
    from public.event_applications application
    where application.id = p_application_id
      and application.submitted_at > now() - interval '2 days'
      and application_emails.reads_as_submitted(application)
      and application_emails.switched_on(application.event_id, 'received')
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

-- As 20261228213001 defined it, and never one skipped since it was found due.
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
        and delivery.skipped_at is null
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

drop function application_emails.received_enabled(uuid);

-- 4. Status ---------------------------------------------------------------------------

-- As 20261228213001 defined it, with every switch and reminder time.
create or replace function public.event_email_status(p_event_id uuid)
returns table (email text, sent integer, waiting integer, failed integer)
language sql stable security definer set search_path = '' as $$
  with event as (
    select e.id, e.canceled_at, e.starts_at,
      coalesce(coalesce(e.ends_at, e.starts_at) <= now(), false) as ended
    from public.events e
    where e.id = p_event_id
  ), application_due as (
    select due.application_id, due.kind, due.key
    from application_emails.due_work(array[p_event_id]) due
  ), reminder_due as (
    select due.ticket_id, due.kind
    from event_reminders.due_work(array[p_event_id]) due
  ), wanted_reminders as (
    select wanted.kind, wanted.stale_at from event_reminders.wanted(p_event_id) wanted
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
        -- Stopped on purpose, now or before the email was switched on again.
        when event.canceled_at is not null or delivery.skipped_at is not null
          or not application_emails.switched_on(event.id, delivery.kind) then null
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
        -- Too late, unless it was switched off.
        when event.canceled_at is null and exists (
          select 1 from wanted_reminders wanted where wanted.kind = send.kind and now() >= wanted.stale_at
        ) then 'failed'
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

-- 5. Right before a send ----------------------------------------------------------------

-- A route claims a batch and sends it over about half a minute. Whether a
-- claimed email should still go: false once its email or reminder time is
-- switched off, even if it was switched on again, or its ticket is gone.
create function public.claimed_email_still_on(p_claim_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from application_emails.deliveries delivery
    join public.event_applications application on application.id = delivery.application_id
    where delivery.id = p_claim_id
      and delivery.skipped_at is null
      and application_emails.switched_on(application.event_id, delivery.kind)
  ) or exists (
    select 1
    from event_reminders.sends send
    join public.event_tickets ticket on ticket.id = send.ticket_id
    cross join lateral event_reminders.wanted(ticket.event_id) wanted
    where send.id = p_claim_id and wanted.kind = send.kind
  );
$$;

revoke all on function public.claimed_email_still_on(uuid) from public, anon, authenticated;
grant execute on function public.claimed_email_still_on(uuid) to service_role;

-- 6. Saving ---------------------------------------------------------------------------

-- Switches one application email. Switching it on skips everything already
-- due. The event is locked and has a settings row (lock_event_settings).
create function application_emails.set_switch(p_event_id uuid, p_email text, p_enabled boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if application_emails.switched_on(p_event_id, p_email) = p_enabled then return; end if;
  update public.event_email_settings
  set switched_off = case when p_enabled then array_remove(switched_off, p_email) else switched_off || p_email end
  where event_id = p_event_id;
  if not p_enabled then return; end if;

  insert into application_emails.deliveries as delivery (application_id, kind, key, skipped_at)
  select application.id, p_email,
    case when p_email = 'offer_reminder' then application_emails.deadline_key(application.offer_expires_at)
      else p_email end,
    now()
  from public.event_applications application
  where application.event_id = p_event_id
    and case p_email
      when 'received' then application.status <> 'draft' and application.submitted_at > now() - interval '2 days'
      when 'offer_reminder' then application.status = 'accepted'
        and application.offer_expires_at <= now() + interval '24 hours'
      else application.status::text = p_email and public.application_decisions_released(p_event_id)
    end
  on conflict (application_id, kind, key) do update set skipped_at = excluded.skipped_at
    where delivery.sent_at is null;
end;
$$;

revoke all on function application_emails.set_switch(uuid, text, boolean) from public, anon, authenticated, service_role;

-- For older code. As 20261228213001 defined it, through `set_switch`.
create or replace function public.save_event_application_received(p_event_id uuid, p_enabled boolean, p_expected boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_stored boolean;
begin
  if p_enabled is null then raise exception 'Unknown setting.'; end if;
  v_stored := (application_emails.lock_event_settings(p_event_id)).application_received_enabled;
  if v_stored = p_enabled then return true; end if;
  if v_stored is distinct from p_expected then return false; end if;
  perform application_emails.set_switch(p_event_id, 'received', p_enabled);
  return true;
end;
$$;

-- Saves everything about one email together. `p_expected` is what the page
-- loaded: {"enabled", "message"}, plus "times" for the reminder. False, and
-- nothing changes, when that is no longer what is stored. Saving what is
-- already there succeeds, so a retry after a lost response does too.
create function public.save_event_email(
  p_event_id uuid,
  p_email text,
  p_enabled boolean,
  p_times text[],
  p_message jsonb,
  p_expected jsonb
)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_is_decision boolean := p_email in ('accepted', 'waitlisted', 'rejected');
  v_is_reminder boolean := p_email = 'event_reminder';
  v_settings public.event_email_settings;
  v_choice record;
  v_messages jsonb;
  v_times text[];
  v_stored jsonb;
  v_wanted jsonb;
begin
  if p_enabled is null then raise exception 'Unknown setting.'; end if;
  if not p_enabled and p_email in ('accepted', 'registration_confirmed', 'refund_issued') then
    raise exception 'This email is always on.' using hint = 'EMAIL_ALWAYS_ON';
  end if;
  if p_email is null or p_email not in ('received', 'accepted', 'waitlisted', 'rejected', 'offer_reminder',
    'registration_confirmed', 'event_reminder') then
    raise exception 'Unknown email.';
  end if;
  if v_is_reminder and exists (
    select 1 from unnest(p_times) chosen (kind)
    where chosen.kind is null or chosen.kind not in (select kinds.kind from event_reminders.kinds() kinds)
  ) then
    raise exception 'Unknown reminder time.';
  end if;
  if v_is_reminder and p_enabled and coalesce(cardinality(p_times), 0) = 0 then
    raise exception 'Choose at least one reminder time.' using hint = 'REMINDER_TIME_REQUIRED';
  end if;

  v_settings := application_emails.lock_event_settings(p_event_id);
  if v_is_decision then
    select decision_messages into v_messages
    from public.event_application_settings where event_id = p_event_id for update;
    v_messages := coalesce(v_messages, '{}'::jsonb);
  else
    v_messages := v_settings.messages;
  end if;

  v_stored := jsonb_build_object('message', coalesce(v_messages -> p_email, 'null'::jsonb));
  v_wanted := jsonb_build_object('message', coalesce(p_message, 'null'::jsonb), 'enabled', p_enabled);
  if v_is_reminder then
    select * into v_choice from public.event_reminder_choice(p_event_id);
    -- In order, and never none: off with nothing ticked keeps the last choice.
    v_times := array(
      select kinds.kind from event_reminders.kinds() kinds
      where kinds.kind = any (case when cardinality(p_times) > 0 then p_times else v_choice.times end)
      order by kinds.lead_time desc);
    v_stored := v_stored || jsonb_build_object('enabled', v_choice.enabled, 'times', v_choice.times);
    v_wanted := v_wanted || jsonb_build_object('times', v_times);
  else
    v_stored := v_stored || jsonb_build_object('enabled', not (p_email = any (v_settings.switched_off)));
  end if;

  if v_stored = v_wanted then return true; end if;
  if v_stored is distinct from p_expected then return false; end if;

  if v_is_reminder then
    if v_stored - 'message' <> v_wanted - 'message' then
      perform event_reminders.set_choice(p_event_id, p_enabled, v_times);
      -- For older code. Only when it changes: it moves the event's revision on.
      update public.events event set reminder_schedule = event_reminders.legacy_schedule(p_enabled, v_times)
      where event.id = p_event_id
        and event.reminder_schedule <> event_reminders.legacy_schedule(p_enabled, v_times);
    end if;
  elsif p_email not in ('accepted', 'registration_confirmed') then
    perform application_emails.set_switch(p_event_id, p_email, p_enabled);
  end if;

  if v_stored -> 'message' <> v_wanted -> 'message' then
    v_messages := v_messages || jsonb_build_object(p_email, v_wanted -> 'message');
    if v_is_decision then
      insert into public.event_application_settings (event_id, decision_messages) values (p_event_id, v_messages)
      on conflict (event_id) do update set decision_messages = excluded.decision_messages;
    else
      update public.event_email_settings set messages = v_messages where event_id = p_event_id;
    end if;
  end if;
  return true;
end;
$$;

revoke all on function public.save_event_email(uuid, text, boolean, text[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_event_email(uuid, text, boolean, text[], jsonb, jsonb) to service_role;
