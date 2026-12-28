-- Email within Resend's free plan: 100 a day, reset at midnight UTC
-- (supabase/README.md, "Daily bulk email cap" and "Receipt retries").
--
-- 1. `bulk_email.allowance`: how many bulk emails (decisions, offer reminders
--    and event reminders) may still go out today under a cap the caller
--    passes. It counts the two delivery tables; there is no other ledger.
-- 2. `claim_application_emails` and `claim_event_reminders` take that cap as
--    `p_daily_cap`. Null, the default, means no cap, so the deployed code's
--    calls behave as before. A new parameter needs a drop (a second overload
--    would make those calls ambiguous), so the grants are repeated.
--    Decisions also go out in order: accepted, waitlisted, rejected.
-- 3. The day-before event reminder stays due for 12 hours, not 6, so one held
--    back by the cap still goes out after the reset at midnight UTC (5 PM in
--    Vancouver).
-- 4. Receipt retries: two columns on `purchases`, the private
--    `purchase_receipts` schema, three service-role functions and the
--    `retry-purchase-receipts` cron job. A receipt that never went out is
--    sent again for three days after the purchase was fulfilled.
--
-- No new Vault secret: the receipts job derives its URL from
-- `application_emails_url` and signs with `application_emails_secret`, so it
-- does nothing where those are absent (local and preview databases).

-- 1. The cap --------------------------------------------------------------------

create schema bulk_email;
revoke all on schema bulk_email from public, anon, authenticated, service_role;

-- How many of p_limit emails may be claimed now. Counts what was sent since
-- midnight UTC plus the claims a route is still sending (fresh ones: a claim
-- older than 15 minutes is retried, not in flight). The transaction lock makes
-- counting and claiming one step across both queues, which run at the same
-- minute. p_event_ids narrows the count as it narrows the claim, for tests.
create function bulk_email.allowance(p_limit integer, p_daily_cap integer, p_event_ids uuid[])
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_used integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('bulk_email.daily_cap', 0));
  if p_daily_cap is null then
    return p_limit;
  end if;

  -- A new statement, so it sees what the previous lock holder committed.
  select
    (
      select count(*)
      from application_emails.deliveries delivery
      join public.event_applications application on application.id = delivery.application_id
      where (p_event_ids is null or application.event_id = any (p_event_ids))
        and (
          -- The backfill marked rows sent without sending them.
          (delivery.sent_at >= v_day_start and delivery.last_error_code is distinct from 'BACKFILL')
          or (delivery.sent_at is null and delivery.claimed_at > now() - interval '15 minutes')
        )
    ) + (
      select count(*)
      from event_reminders.sends send
      join public.event_tickets ticket on ticket.id = send.ticket_id
      where (p_event_ids is null or ticket.event_id = any (p_event_ids))
        and (
          send.sent_at >= v_day_start
          or (send.sent_at is null and send.claimed_at > now() - interval '15 minutes')
        )
    )
  into v_used;

  return least(p_limit, greatest(p_daily_cap - v_used, 0));
end;
$$;

revoke all on all functions in schema bulk_email from public, anon, authenticated, service_role;

-- 2. Claiming under the cap -----------------------------------------------------

-- As 20261224040015 defined it, plus the cap and the order.
drop function public.claim_application_emails(integer, uuid[]);

create function public.claim_application_emails(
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
  decision_message jsonb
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
    order by
      case due.kind
        when 'offer_reminder' then 0
        when 'accepted' then 1
        when 'waitlisted' then 2
        else 3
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
    application.offer_expires_at,
    event.starts_at,
    event.ends_at,
    -- Null for a reminder, whose kind is never a key.
    nullif(settings.decision_messages -> claimed.kind, 'null'::jsonb)
  from claimed
  join public.event_applications application on application.id = claimed.application_id
  join public.events event on event.id = application.event_id
  join public.user_info applicant on applicant.id = application.user_id
  left join public.event_application_settings settings on settings.event_id = event.id;
end;
$$;

revoke all on function public.claim_application_emails(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.claim_application_emails(integer, uuid[], integer) to service_role;

-- As 20261121211854 defined it, plus the cap.
drop function public.claim_event_reminders(integer, uuid[]);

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
  location    jsonb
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
    event_reminders.ticket_location(event.id)
  from claimed
  join public.event_tickets ticket on ticket.id = claimed.ticket_id
  join public.events event on event.id = ticket.event_id
  join public.user_info holder on holder.id = ticket.user_id;
end;
$$;

revoke all on function public.claim_event_reminders(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.claim_event_reminders(integer, uuid[], integer) to service_role;

-- 3. The day-before reminder's window -------------------------------------------

-- As 20261121211854 defined it, but the day-before reminder goes stale 12
-- hours before the start instead of 18.
create or replace function event_reminders.due_work(p_event_ids uuid[] default null)
returns table (ticket_id uuid, kind text)
language sql stable security definer set search_path = '' as $$
  select ticket.id, reminder.kind
  from public.events event
  cross join lateral (
    values ('1d', interval '24 hours', interval '12 hours'),
           ('2h', interval '2 hours', interval '0 hours')
  ) reminder (kind, lead_time, stale_after)
  join public.event_tickets ticket on ticket.event_id = event.id
  join public.user_info holder on holder.id = ticket.user_id
  where (p_event_ids is null or event.id = any (p_event_ids))
    and event.reminder_schedule in (reminder.kind, 'both')
    and event.status = 'active'
    and event.canceled_at is null
    and event.starts_at is not null
    and now() >= event.starts_at - reminder.lead_time
    and now() < event.starts_at - reminder.stale_after
    -- Registered after the send time: this reminder isn't theirs.
    and ticket.created_at <= event.starts_at - reminder.lead_time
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

revoke all on function event_reminders.due_work(uuid[]) from public, anon, authenticated, service_role;

-- 4. Receipt retries --------------------------------------------------------------

-- Written by the functions below only. Members read their own purchases and
-- have no insert, update or delete policy, which covers these columns too.
alter table public.purchases
  add column confirmation_email_attempts integer not null default 0,
  add column confirmation_email_retry_at timestamptz;

comment on column public.purchases.confirmation_email_attempts is
  'Times the receipt retry job has tried the confirmation email, up to five. Sends at checkout or from a webhook are not counted.';
comment on column public.purchases.confirmation_email_retry_at is
  'The receipt retry job leaves the confirmation email alone until then, after a failed try.';

create schema purchase_receipts;
revoke all on schema purchase_receipts from public, anon, authenticated, service_role;

-- Whether a purchase's receipt is due for a retry: fulfilled between ten
-- minutes and three days ago (checkout and its webhooks send the rest) and
-- never sent, by anyone. `confirmation_email_attempted_at` is the claim the
-- normal path takes too; one older than 15 minutes was left by a function that
-- died. A ticket refunded in full gets no receipt, as in fulfillment.
create function purchase_receipts.is_due(purchase public.purchases)
returns boolean
language sql stable set search_path = '' as $$
  select purchase.status = 'completed'
    and purchase.fulfilled_at > now() - interval '3 days'
    and purchase.fulfilled_at <= now() - interval '10 minutes'
    and purchase.confirmation_email_sent_at is null
    and (
      purchase.confirmation_email_attempted_at is null
      or purchase.confirmation_email_attempted_at <= now() - interval '15 minutes'
    )
    and purchase.confirmation_email_attempts < 5
    and (purchase.confirmation_email_retry_at is null or purchase.confirmation_email_retry_at <= now())
    and not (
      purchase.kind = 'event_ticket'
      and purchase.amount_cents > 0
      and purchase.refunded_cents >= purchase.amount_cents
    );
$$;

-- Claims up to p_limit due receipts (at most 100), oldest first. `attempts`
-- counts this one. A purchase something else is updating is skipped, and the
-- conditions are checked again once its row is locked. Deleted accounts are
-- skipped: their address is a placeholder.
create function public.claim_purchase_receipts(
  p_limit integer default 25,
  p_purchase_ids uuid[] default null
)
returns table (
  purchase_id uuid,
  kind        text,
  attempts    integer,
  email       text
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with picked as (
    select purchase.id, buyer.email
    from public.purchases purchase
    join public.user_info buyer on buyer.id = purchase.user_id
    where (p_purchase_ids is null or purchase.id = any (p_purchase_ids))
      and purchase_receipts.is_due(purchase)
      and buyer.deleted_at is null
    order by purchase.fulfilled_at, purchase.id
    limit greatest(least(coalesce(p_limit, 25), 100), 0)
    for update of purchase skip locked
  )
  update public.purchases purchase
  set confirmation_email_attempted_at = now(),
      confirmation_email_attempts = purchase.confirmation_email_attempts + 1
  from picked
  where purchase.id = picked.id
  returning purchase.id, purchase.kind, purchase.confirmation_email_attempts, picked.email;
end;
$$;

-- Records one claimed receipt: sent, or failed, which hands the claim back and
-- waits an hour per attempt so far before the next (about ten hours in all, so
-- an outage at Resend doesn't use them up). Returns the attempts so far, or
-- null when it isn't claimed.
create function public.complete_purchase_receipt(p_purchase_id uuid, p_sent boolean)
returns integer
language sql security definer set search_path = '' as $$
  update public.purchases
  set confirmation_email_sent_at = case when p_sent then now() end,
      confirmation_email_attempted_at = case when p_sent then confirmation_email_attempted_at end,
      confirmation_email_retry_at =
        case when not p_sent then now() + confirmation_email_attempts * interval '1 hour' end
  where id = p_purchase_id
    and confirmation_email_sent_at is null
    and confirmation_email_attempted_at is not null
  returning confirmation_email_attempts;
$$;

-- Hands back claims the route didn't try (Resend's rate limit or quota, or no
-- API key), without counting an attempt. Returns how many it released.
create function public.release_purchase_receipts(p_purchase_ids uuid[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.purchases
  set confirmation_email_attempted_at = null,
      confirmation_email_attempts = greatest(confirmation_email_attempts - 1, 0)
  where id = any (p_purchase_ids)
    and confirmation_email_sent_at is null
    and confirmation_email_attempted_at is not null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.claim_purchase_receipts(integer, uuid[]) from public, anon, authenticated;
revoke all on function public.complete_purchase_receipt(uuid, boolean) from public, anon, authenticated;
revoke all on function public.release_purchase_receipts(uuid[]) from public, anon, authenticated;
grant execute on function public.claim_purchase_receipts(integer, uuid[]) to service_role;
grant execute on function public.complete_purchase_receipt(uuid, boolean) to service_role;
grant execute on function public.release_purchase_receipts(uuid[]) to service_role;

-- When a receipt is due and the application emails' Vault secrets are set,
-- POST to the receipts route beside the stored URL, signed as that job signs
-- but over its own message, `purchase-receipts:<unix-seconds>`. A stored URL
-- that doesn't end in /application-emails names no known route, so nothing is
-- called.
create function purchase_receipts.dispatch()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_signed_at text;
begin
  delete from cron.job_run_details
  where command = 'select purchase_receipts.dispatch()'
    and database = current_database() and username = current_user
    and end_time < now() - interval '7 days';

  if not exists (
    select 1
    from public.purchases purchase
    join public.user_info buyer on buyer.id = purchase.user_id
    where purchase_receipts.is_due(purchase)
      and buyer.deleted_at is null
  ) then
    return;
  end if;

  select regexp_replace(decrypted_secret, '/application-emails/?$', '/purchase-receipts')
  into v_url from vault.decrypted_secrets
  where name = 'application_emails_url' and decrypted_secret ~ '/application-emails/?$';
  select decrypted_secret into v_secret from vault.decrypted_secrets
  where name = 'application_emails_secret';
  if v_url is null or v_secret is null or v_secret = '' then
    return;
  end if;

  v_signed_at := floor(extract(epoch from clock_timestamp()))::bigint::text;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'x-purchase-receipts-timestamp', v_signed_at,
      'x-purchase-receipts-signature',
        encode(extensions.hmac('purchase-receipts:' || v_signed_at, v_secret, 'sha256'), 'hex'),
      'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    -- A batch of 25 is paced under Resend's per-second limit.
    timeout_milliseconds := 60000);
exception when others then
  -- Never surface SQLERRM: it can quote the URL or the secret.
  raise warning 'purchase_receipts.dispatch failed (SQLSTATE %)', sqlstate;
end;
$$;

revoke all on all functions in schema purchase_receipts from public, anon, authenticated, service_role;

-- Every ten minutes, at minutes the two bulk jobs don't start on, so their
-- batches don't share Resend's per-second limit.
select cron.schedule('retry-purchase-receipts', '7-57/10 * * * *', 'select purchase_receipts.dispatch()');
