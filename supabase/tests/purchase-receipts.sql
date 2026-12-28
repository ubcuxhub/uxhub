-- Receipt retries (supabase/README.md, "Receipt retries"): browser roles reach
-- neither the schema nor the functions, and the cron job calls only the
-- receipts route beside the application emails URL in Vault, signed over its
-- own message. What is due, and each outcome, is covered in
-- src/features/payments/purchase-receipts.integration.test.ts.
reset role;
\o /dev/null
select set_config('request.jwt.claims', '{}', true);
\o

insert into public.user_info (email, first_name, last_name, role_access)
values ('rls-receipt-member@example.test', 'Receipt', 'Member', 'basic')
returning id \gset receipt_member_
insert into public.membership_types (name, slug, description, price)
values ('RLS Receipt', 'rls-receipt', 'RLS receipt tier', 10)
returning id \gset receipt_tier_
insert into public.purchases (
  user_id, kind, membership_type_id, status, amount_cents, currency, idempotency_key, fulfilled_at
)
values (:'receipt_member_id', 'membership', :'receipt_tier_id', 'completed', 1000, 'CAD', 'rls-receipt', now() - interval '1 hour');

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_schema_privilege(v_role, 'purchase_receipts', 'usage')
       or has_function_privilege(v_role, 'public.claim_purchase_receipts(integer, uuid[])', 'execute')
       or has_function_privilege(v_role, 'public.complete_purchase_receipt(uuid, boolean)', 'execute')
       or has_function_privilege(v_role, 'public.release_purchase_receipts(uuid[])', 'execute') then
      raise exception '% can reach the receipt retries', v_role;
    end if;
  end loop;
  if has_schema_privilege('service_role', 'purchase_receipts', 'usage') then
    raise exception 'the service role can use the purchase_receipts schema directly';
  end if;
  if not has_function_privilege('service_role', 'public.claim_purchase_receipts(integer, uuid[])', 'execute') then
    raise exception 'the service role cannot claim receipts';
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

  perform vault.create_secret('rls-receipt-secret', 'application_emails_secret');
  perform purchase_receipts.dispatch();
  perform vault.create_secret('https://receipts.example.test/somewhere-else', 'application_emails_url');
  perform purchase_receipts.dispatch();
  if exists (select 1 from net.http_request_queue where id > v_before) then
    raise exception 'the job called out without a URL it knows';
  end if;

  delete from vault.secrets where name = 'application_emails_url';
  perform vault.create_secret(
    'https://receipts.example.test/api/internal/application-emails', 'application_emails_url');
  perform purchase_receipts.dispatch();
  select * into v_request from net.http_request_queue where id > v_before;
  if not found or v_request.method <> 'POST'
     or v_request.url <> 'https://receipts.example.test/api/internal/purchase-receipts' then
    raise exception 'the job did not POST to the receipts route';
  end if;
  v_signed_at := v_request.headers ->> 'x-purchase-receipts-timestamp';
  if v_request.headers ->> 'x-purchase-receipts-signature' is distinct from
     encode(extensions.hmac('purchase-receipts:' || v_signed_at, 'rls-receipt-secret', 'sha256'), 'hex') then
    raise exception 'the job signed the request wrongly';
  end if;
  if v_request.headers::text like '%rls-receipt-secret%' then
    raise exception 'the job put the secret in the request';
  end if;
end $$;
