-- Refund email retries (supabase/README.md, "Refund email retries"): browser
-- roles reach neither the schema nor the functions, and the cron job calls only
-- the refund emails route beside the application emails URL in Vault, signed
-- over its own message. What is due, and each outcome, is covered in
-- src/features/payments/refund-email-retries.integration.test.ts.
reset role;
\o /dev/null
select set_config('request.jwt.claims', '{}', true);
\o

insert into public.user_info (email, first_name, last_name, role_access)
values ('rls-refund-member@example.test', 'Refund', 'Member', 'basic')
returning id \gset refund_member_
insert into public.membership_types (name, slug, description, price)
values ('RLS Refund', 'rls-refund', 'RLS refund tier', 10)
returning id \gset refund_tier_
insert into public.purchases (
  user_id, kind, membership_type_id, status, amount_cents, currency, idempotency_key, refunded_cents, refunded_at
)
values (:'refund_member_id', 'membership', :'refund_tier_id', 'completed', 1000, 'CAD', 'rls-refund', 1000, now() - interval '1 hour')
returning id \gset refund_purchase_
insert into public.purchase_refund_emails (square_refund_id, purchase_id, amount_cents, currency, created_at)
values ('rls-refund-1', :'refund_purchase_id', 1000, 'CAD', now() - interval '1 hour');

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_schema_privilege(v_role, 'refund_emails', 'usage')
       or has_function_privilege(v_role, 'public.claim_refund_emails(integer, text[])', 'execute')
       or has_function_privilege(v_role, 'public.complete_refund_email(text, boolean)', 'execute')
       or has_function_privilege(v_role, 'public.release_refund_emails(text[])', 'execute') then
      raise exception '% can reach the refund email retries', v_role;
    end if;
  end loop;
  if has_schema_privilege('service_role', 'refund_emails', 'usage') then
    raise exception 'the service role can use the refund_emails schema directly';
  end if;
  if not has_function_privilege('service_role', 'public.claim_refund_emails(integer, text[])', 'execute') then
    raise exception 'the service role cannot claim refund emails';
  end if;
end $$;

-- Earlier files in this transaction may have stored the Vault secrets.
do $$
declare
  v_before bigint;
  v_request record;
  v_signed_at text;
begin
  delete from vault.secrets where name in ('application_emails_url', 'application_emails_secret');
  select coalesce(max(id), 0) into v_before from net.http_request_queue;

  perform vault.create_secret('rls-refund-secret', 'application_emails_secret');
  perform refund_emails.dispatch();
  perform vault.create_secret('https://refunds.example.test/somewhere-else', 'application_emails_url');
  perform refund_emails.dispatch();
  if exists (select 1 from net.http_request_queue where id > v_before) then
    raise exception 'the job called out without a URL it knows';
  end if;

  delete from vault.secrets where name = 'application_emails_url';
  perform vault.create_secret(
    'https://refunds.example.test/api/internal/application-emails', 'application_emails_url');
  perform refund_emails.dispatch();
  select * into v_request from net.http_request_queue where id > v_before;
  if not found or v_request.method <> 'POST'
     or v_request.url <> 'https://refunds.example.test/api/internal/refund-emails' then
    raise exception 'the job did not POST to the refund emails route';
  end if;
  v_signed_at := v_request.headers ->> 'x-refund-emails-timestamp';
  if v_request.headers ->> 'x-refund-emails-signature' is distinct from
     encode(extensions.hmac('refund-emails:' || v_signed_at, 'rls-refund-secret', 'sha256'), 'hex') then
    raise exception 'the job signed the request wrongly';
  end if;
  if v_request.headers::text like '%rls-refund-secret%' then
    raise exception 'the job put the secret in the request';
  end if;
end $$;
