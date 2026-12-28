-- Retries for the "Application received" and refund emails (supabase/README.md,
-- "Application emails" and "Refund email retries").
--
-- 1. "Application received" joins the application email queue as the kind
--    `received`. The submit action records and claims its delivery with
--    `claim_received_application_email`, sends at once, and completes or
--    releases it. The job only retries rows that exist, so an application
--    submitted before this, or through code that doesn't record one, is never
--    emailed by it. It stops two days after submission, or once the applicant
--    can see a decision. A decision still hidden changes nothing.
-- 2. `claim_application_emails` sends those last, under the daily cap, and
--    returns the release date their copy names. A new output column needs a
--    drop, so the grants are repeated. Same arguments, so the deployed code's
--    calls behave as before.
-- 3. Refund emails: two columns on `purchase_refund_emails`, the private
--    `refund_emails` schema, three service-role functions and the
--    `retry-refund-emails` cron job, as the receipts have.
--
-- No new Vault secret: the refund job derives its URL from
-- `application_emails_url` and signs with `application_emails_secret`.

-- 1. Application received -------------------------------------------------------

alter table application_emails.deliveries
  drop constraint deliveries_kind_check,
  add constraint deliveries_kind_check
    check (kind in ('accepted', 'waitlisted', 'rejected', 'offer_reminder', 'received'));

-- Whether the applicant sees the application as submitted, as
-- get_my_event_applications shows it: undecided, or decided and not released.
-- A hidden decision must not change whether or when an email goes out.
create function application_emails.reads_as_submitted(application public.event_applications)
returns boolean
language sql stable set search_path = '' as $$
  select application.status = 'submitted'
    or (application.status <> 'draft'
      and not public.application_decisions_released(application.event_id));
$$;

revoke all on function application_emails.reads_as_submitted(public.event_applications)
  from public, anon, authenticated, service_role;

-- Records and claims the one received email of an application just submitted,
-- for the submit action to send. No row when it was recorded before, whether
-- or not it was sent: the job has it from then on. Not capped, but it counts
-- toward the day's bulk emails. `decisions_release_at` is null once passed.
create function public.claim_received_application_email(p_application_id uuid)
returns table (delivery_id uuid, decisions_release_at timestamptz)
language sql security definer set search_path = '' as $$
  with claimed as (
    insert into application_emails.deliveries (application_id, kind, key, claimed_at, attempts)
    select application.id, 'received', 'received', now(), 1
    from public.event_applications application
    where application.id = p_application_id
      and application.submitted_at > now() - interval '2 days'
      and application_emails.reads_as_submitted(application)
    on conflict (application_id, kind, key) do nothing
    returning id, application_id
  )
  select claimed.id,
    case when settings.decisions_release_at > now() then settings.decisions_release_at end
  from claimed
  join public.event_applications application on application.id = claimed.application_id
  left join public.event_application_settings settings on settings.event_id = application.event_id;
$$;

revoke all on function public.claim_received_application_email(uuid) from public, anon, authenticated;
grant execute on function public.claim_received_application_email(uuid) to service_role;

-- As 20261122062609 defined it, plus the received emails.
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

-- 2. Claiming ---------------------------------------------------------------------

-- As 20261228025950 defined it, plus the received emails.
drop function public.claim_application_emails(integer, uuid[], integer);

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
    -- Null for a reminder or a received email, whose kinds are never keys.
    nullif(settings.decision_messages -> claimed.kind, 'null'::jsonb),
    case when claimed.kind = 'received' and settings.decisions_release_at > now()
      then settings.decisions_release_at end
  from claimed
  join public.event_applications application on application.id = claimed.application_id
  join public.events event on event.id = application.event_id
  join public.user_info applicant on applicant.id = application.user_id
  left join public.event_application_settings settings on settings.event_id = event.id;
end;
$$;

revoke all on function public.claim_application_emails(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.claim_application_emails(integer, uuid[], integer) to service_role;

-- 3. Refund emails ----------------------------------------------------------------

alter table public.purchase_refund_emails
  add column email_attempts integer not null default 0,
  add column email_retry_at timestamptz;

comment on column public.purchase_refund_emails.email_attempts is
  'Times the refund email retry job has tried this email, up to five. Sends from a webhook are not counted.';
comment on column public.purchase_refund_emails.email_retry_at is
  'The refund email retry job leaves this email alone until then, after a failed try.';

create schema refund_emails;
revoke all on schema refund_emails from public, anon, authenticated, service_role;

-- Whether a refund's email is due for a retry: first seen between ten minutes
-- and three days ago and never sent. The webhook adds a row only for a refund
-- it is about to email, so a refund that shouldn't be emailed has none.
-- `email_attempted_at` is the claim the webhook takes too; one older than 15
-- minutes was left by a function that died.
create function refund_emails.is_due(refund public.purchase_refund_emails)
returns boolean
language sql stable set search_path = '' as $$
  select refund.created_at > now() - interval '3 days'
    and refund.created_at <= now() - interval '10 minutes'
    and refund.email_sent_at is null
    and (
      refund.email_attempted_at is null
      or refund.email_attempted_at <= now() - interval '15 minutes'
    )
    and refund.email_attempts < 5
    and (refund.email_retry_at is null or refund.email_retry_at <= now());
$$;

-- Claims up to p_limit due refund emails (at most 100), oldest first.
-- `attempts` counts this one. A row something else is updating is skipped, and
-- the conditions are checked again once it is locked. Deleted accounts are
-- skipped: their address is a placeholder. p_refund_ids narrows it, for tests.
create function public.claim_refund_emails(
  p_limit integer default 25,
  p_refund_ids text[] default null
)
returns table (
  square_refund_id text,
  purchase_id      uuid,
  amount_cents     integer,
  currency         text,
  attempts         integer,
  email            text
)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with picked as (
    select refund.square_refund_id, buyer.email
    from public.purchase_refund_emails refund
    join public.purchases purchase on purchase.id = refund.purchase_id
    join public.user_info buyer on buyer.id = purchase.user_id
    where (p_refund_ids is null or refund.square_refund_id = any (p_refund_ids))
      and refund_emails.is_due(refund)
      and buyer.deleted_at is null
    order by refund.created_at, refund.square_refund_id
    limit greatest(least(coalesce(p_limit, 25), 100), 0)
    for update of refund skip locked
  )
  update public.purchase_refund_emails refund
  set email_attempted_at = now(),
      email_attempts = refund.email_attempts + 1
  from picked
  where refund.square_refund_id = picked.square_refund_id
  returning refund.square_refund_id, refund.purchase_id, refund.amount_cents,
    refund.currency, refund.email_attempts, picked.email;
end;
$$;

-- Records one claimed refund email: sent, or failed, which hands the claim
-- back and waits an hour per attempt so far. Returns the attempts so far, or
-- null when it isn't claimed.
create function public.complete_refund_email(p_refund_id text, p_sent boolean)
returns integer
language sql security definer set search_path = '' as $$
  update public.purchase_refund_emails
  set email_sent_at = case when p_sent then now() end,
      email_attempted_at = case when p_sent then email_attempted_at end,
      email_retry_at = case when not p_sent then now() + email_attempts * interval '1 hour' end
  where square_refund_id = p_refund_id
    and email_sent_at is null
    and email_attempted_at is not null
  returning email_attempts;
$$;

-- Hands back claims the route didn't try (Resend's rate limit or quota, or no
-- API key), without counting an attempt. Returns how many it released.
create function public.release_refund_emails(p_refund_ids text[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.purchase_refund_emails
  set email_attempted_at = null,
      email_attempts = greatest(email_attempts - 1, 0)
  where square_refund_id = any (p_refund_ids)
    and email_sent_at is null
    and email_attempted_at is not null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.claim_refund_emails(integer, text[]) from public, anon, authenticated;
revoke all on function public.complete_refund_email(text, boolean) from public, anon, authenticated;
revoke all on function public.release_refund_emails(text[]) from public, anon, authenticated;
grant execute on function public.claim_refund_emails(integer, text[]) to service_role;
grant execute on function public.complete_refund_email(text, boolean) to service_role;
grant execute on function public.release_refund_emails(text[]) to service_role;

-- As purchase_receipts.dispatch, for the refund emails route, signed over
-- `refund-emails:<unix-seconds>`.
create function refund_emails.dispatch()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_signed_at text;
begin
  delete from cron.job_run_details
  where command = 'select refund_emails.dispatch()'
    and database = current_database() and username = current_user
    and end_time < now() - interval '7 days';

  if not exists (
    select 1
    from public.purchase_refund_emails refund
    join public.purchases purchase on purchase.id = refund.purchase_id
    join public.user_info buyer on buyer.id = purchase.user_id
    where refund_emails.is_due(refund)
      and buyer.deleted_at is null
  ) then
    return;
  end if;

  select regexp_replace(decrypted_secret, '/application-emails/?$', '/refund-emails')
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
      'x-refund-emails-timestamp', v_signed_at,
      'x-refund-emails-signature',
        encode(extensions.hmac('refund-emails:' || v_signed_at, v_secret, 'sha256'), 'hex'),
      'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    -- A batch of 25 is paced under Resend's per-second limit.
    timeout_milliseconds := 60000);
exception when others then
  -- Never surface SQLERRM: it can quote the URL or the secret.
  raise warning 'refund_emails.dispatch failed (SQLSTATE %)', sqlstate;
end;
$$;

revoke all on all functions in schema refund_emails from public, anon, authenticated, service_role;

-- Every ten minutes, at minutes no other email job starts on, so their batches
-- don't share Resend's per-second limit.
select cron.schedule('retry-refund-emails', '3-53/10 * * * *', 'select refund_emails.dispatch()');
