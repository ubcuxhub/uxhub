-- Drops legacy event pricing, where one member price covered every membership,
-- even an expired one. Every event now follows the Free/Paid rules.
--
-- `pricing_policy` stays, always 'figma', because the deployment before this
-- one still reads it. Drop the column in a later migration.

-- What a student pays now: their active membership's price, or the regular one.
CREATE OR REPLACE FUNCTION public.event_checkout_amount(p_event_id uuid, p_user_id uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select round(100 * case when u.membership_type_id is not null
      and (u.membership_expires_at is null or u.membership_expires_at > now())
      and (s.membership_term_ends_at is null or s.membership_term_ends_at > now())
      then coalesce((e.tier_prices ->> u.membership_type_id::text)::numeric, e.member_price)
    else e.regular_price end)::bigint
  from public.events e join public.user_info u on u.id = p_user_id and u.deleted_at is null
  left join public.app_settings s on true where e.id = p_event_id;
$function$;

-- Every purchase must match the checkout price; tickets and offers only take
-- the event lock.
CREATE OR REPLACE FUNCTION public.guard_event_checkout_configuration()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.event_id is not null then
    perform 1 from public.events where id = new.event_id for update;
    if tg_table_name = 'purchases' then
      if new.amount_cents is distinct from public.event_checkout_amount(new.event_id,new.user_id) then
        raise exception 'Ticket price has changed. Refresh checkout.';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

-- Every event is Free or Paid once it has an amount.
CREATE OR REPLACE FUNCTION public.guard_event_builder_settings()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tier text;
  v_price jsonb;
begin
  -- A write that names only an amount is configured as Free or Paid from it.
  new.pricing_policy := 'figma';
  if new.configured_pricing_mode is null and new.regular_price is not null then
    new.configured_pricing_mode := case when new.regular_price = 0 then 'free' else 'paid' end;
    new.configured_price := new.regular_price;
  end if;
  -- Only an unfinished draft has no pricing; publication refuses one.
  if new.configured_pricing_mode is not null then
    new.regular_price := new.configured_price;
    new.member_price := 0;
  end if;
  -- Only paid events price each membership.
  if new.configured_pricing_mode is distinct from 'paid' then
    new.tier_prices := '{}';
  end if;
  if tg_op = 'UPDATE' then
    if old.first_published_at is not null and
      (new.slug is distinct from old.slug or new.configured_slug is distinct from old.configured_slug) then
      -- Initializing the saved configuration with the existing URL is safe.
      if not (old.configured_slug is null and new.configured_slug = old.slug and new.slug is not distinct from old.slug) then
        raise exception 'The page URL is locked after first publication.';
      end if;
    end if;
    new.first_published_at := old.first_published_at;
  end if;
  if tg_op = 'INSERT' or (new.tier_prices, new.regular_price) is distinct from (old.tier_prices, old.regular_price) then
    for v_tier, v_price in select key, value from jsonb_each(new.tier_prices) loop
      if jsonb_typeof(v_price) <> 'number' then
        raise exception 'Each member price must be a nonnegative CAD amount with at most two decimal places.' using hint = 'EVENT_TIER_PRICES_INVALID';
      elsif v_price::numeric < 0 or v_price::numeric <> round(v_price::numeric, 2) then
        raise exception 'Each member price must be a nonnegative CAD amount with at most two decimal places.' using hint = 'EVENT_TIER_PRICES_INVALID';
      elsif v_price::numeric > new.regular_price then
        raise exception 'Member prices can’t be more than the non-member price.' using hint = 'EVENT_TIER_PRICES_INVALID';
      end if;
      -- A membership deleted since it was priced must not block later saves.
      if not exists (select 1 from public.membership_types where id::text = v_tier)
        and (tg_op = 'INSERT' or not old.tier_prices ? v_tier) then
        raise exception 'A member price is set for a membership that doesn’t exist. Reload and try again.' using hint = 'EVENT_TIER_PRICES_INVALID';
      end if;
    end loop;
  end if;
  if new.status <> 'draft' and new.first_published_at is null then new.first_published_at := now(); end if;
  if new.configured_slug is not null and
    (length(new.configured_slug) > 100 or new.configured_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or
     new.configured_slug in ('new','create','create-new','admin','api','auth','portal','events','drafts','dev','settings')) then
    raise exception 'Use a valid, non-reserved page URL of at most 100 characters.';
  end if;
  return new;
end;
$function$;

-- Drafts too: an older working document is configured from its amount.
CREATE OR REPLACE FUNCTION public.save_event_working_document(p_id uuid, p_event_id uuid, p_document jsonb, p_revision integer, p_event_revision integer DEFAULT NULL::integer, p_operation_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  e public.events; s jsonb := p_document->'formState'; eid uuid;
  base text; candidate text; suffix text; n integer := 0; edited boolean;
  amount numeric; tier_amounts jsonb := '{}'; capacity numeric; r jsonb; mirror_id uuid; saved_revision integer; req jsonb; receipt public.admin_event_mutations;
begin
  perform pg_catalog.pg_advisory_xact_lock(20270101,13);
  req := jsonb_build_object('kind','working-document','id',p_id,'event_id',p_event_id,
    'document',p_document,'revision',p_revision,'event_revision',p_event_revision);
  if p_operation_id is not null then
    select * into receipt from public.admin_event_mutations where id=p_operation_id;
    if found then
      if receipt.request <> req then raise exception 'DRAFT_CONFLICT'; end if;
      return receipt.result;
    end if;
  end if;
  if p_document->>'version' <> '1' or jsonb_typeof(s) <> 'object' then raise exception 'Invalid draft document.'; end if;
  if s->'content' is not null and s->'content' <> 'null'::jsonb then
    perform public.validate_event_content(s->'content',true);
  end if;
  select * into e from public.events where id=coalesce(p_event_id,p_id) or p_id=any(legacy_draft_ids) for update;
  if found then
    if e.status <> 'draft' or e.publish_at is not null then raise exception 'Only unscheduled drafts can save working documents.'; end if;
    eid := e.id;
  else
    if p_event_id is not null or p_revision <> 0 then raise exception 'DRAFT_CONFLICT'; end if;
    eid := p_id;
  end if;
  if not (s ? 'pricing_mode') or s->>'configuration_initialized'='false' then
      s:=s||jsonb_build_object('configuration_initialized',true,
       'marketing_mode',coalesce(e.configured_marketing_mode,case when e.marketing_url is not null then 'external' else 'hosted' end),
       'marketing_url',coalesce(e.configured_marketing_url,e.marketing_url,''),
       'page_slug',coalesce(e.configured_slug,e.slug,s->>'page_slug',''),
       'slug_edited',coalesce(e.configured_slug_edited,(s->>'slug_edited')::boolean,true),
       'is_featured',coalesce(e.is_featured,(s->>'is_featured')::boolean,false),
       'pricing_mode',e.configured_pricing_mode,
       'pricing_amount',coalesce(e.configured_price::text,e.regular_price::text,''));
      s:=s-'tier_prices';
    end if;
    -- A document from before Free/Paid pricing is configured from its amount.
    if coalesce(s->>'pricing_mode','') not in ('free','paid') then
      s:=s||jsonb_build_object(
       'pricing_mode',case when public.draft_event_number(coalesce(nullif(s->>'regular_price',''),s->>'pricing_amount'))=0 then 'free' else 'paid' end,
       'pricing_amount',coalesce(nullif(s->>'regular_price',''),s->>'pricing_amount',''));
    end if;
    -- A document from before member prices existed keeps the saved ones.
    if not (s ? 'tier_prices') then
      s:=s||jsonb_build_object('tier_prices',coalesce((select jsonb_object_agg(t.key,t.value) from jsonb_each_text(e.tier_prices) t),'{}'));
    end if;
    if not (s ? 'teams_enabled') or s->>'teams_configuration_initialized'='false' then
      s:=s||jsonb_build_object('teams_configuration_initialized',true,'teams_enabled',coalesce(e.teams_enabled,false),
       'min_team_size',coalesce(e.min_team_size::text,''),'max_team_size',coalesce(e.max_team_size::text,''),
       'team_deadline',coalesce(to_char(public.draft_event_wall_time(e.team_deadline),'YYYY-MM-DD"T"HH24:MI'),''));
    end if;
    if not (s ? 'agenda_enabled') or s->>'schedule_configuration_initialized'='false' then
      s:=s||jsonb_build_object('schedule_configuration_initialized',true,'agenda_enabled',coalesce(e.agenda_enabled,false));
    end if;
    p_document:=jsonb_set(p_document,'{formState}',s);
    edited := coalesce((s->>'slug_edited')::boolean,true);
  base := nullif(s->>'page_slug','');
  if not edited and e.first_published_at is null then
    base := rtrim(left(btrim(regexp_replace(lower(btrim(coalesce(s->>'name',''))),'[^a-z0-9]+','-','g'),'-'),100),'-');
    if base = '' then base := coalesce(e.slug,'event'); end if;
    if base in ('new','create','create-new','admin','api','auth','portal','events','drafts','dev','settings') then base := base || '-event'; end if;
  end if;
  base := coalesce(base,e.slug,'event');
  if length(base)>100 or base !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or base in ('new','create','create-new','admin','api','auth','portal','events','drafts','dev','settings') then
    raise exception 'Use a valid, non-reserved page URL of at most 100 characters.';
  end if;
  if e.first_published_at is not null and base is distinct from e.slug then raise exception 'The page URL is locked after first publication.'; end if;
  candidate := base;
  suffix := substring(e.slug from '-[0-9]+$');
  if not edited and suffix is not null and e.slug=rtrim(left(base,100-length(suffix)),'-')||suffix then candidate:=e.slug; end if;
  loop
    exit when not exists(select 1 from public.event_url_claims where slug=candidate and event_id<>eid)
      and not exists(select 1 from public.events where slug=candidate and id<>eid);
    if edited then raise exception 'This page URL is already in use.'; end if;
    n:=n+1; suffix:='-'||n; candidate:=rtrim(left(base,100-length(suffix)),'-')||suffix;
  end loop;
  p_document := jsonb_set(p_document,'{formState,page_slug}',to_jsonb(candidate));
  -- Compatible response-loss retry. New callers additionally use receipts.
  if e.id is not null and e.working_document = p_document then
    select event_revision into saved_revision from public.admin_event_drafts where event_id=eid and not materialized;
    r:=jsonb_build_object('id',p_id,'event_id',eid,'revision',e.working_revision,'event_revision',coalesce(saved_revision,e.revision),'document',e.working_document);
    if p_operation_id is not null then insert into public.admin_event_mutations(id,request,result) values(p_operation_id,req,r); end if;
    return r;
  end if;
  if e.id is not null and (e.working_revision<>p_revision or
    (p_event_revision is not null and e.revision<>p_event_revision)) then raise exception 'DRAFT_CONFLICT'; end if;
  capacity := public.draft_event_number(s->>'max_capacity');
  if capacity is not null and (capacity<0 or capacity<>trunc(capacity) or capacity>2147483647) then capacity:=null; end if;
  amount := case when s->>'pricing_mode'='free' then 0 else public.draft_event_number(s->>'pricing_amount') end;
  if amount<0 or amount>=1000000 or amount<>round(amount,2) then amount:=null; end if;
  -- Only usable member prices reach the event; the document keeps the exact text.
  if s->>'pricing_mode'='paid' and amount is not null and jsonb_typeof(s->'tier_prices')='object' then
    select coalesce(jsonb_object_agg(priced.id,priced.price),'{}') into tier_amounts
    from (select m.id::text as id, public.draft_event_number(t.value) as price
      from jsonb_each_text(s->'tier_prices') t join public.membership_types m on m.id::text=t.key) priced
    where priced.price>=0 and priced.price<=amount and priced.price=round(priced.price,2);
  end if;
  if e.id is null then
    insert into public.events(id,name,slug,status,description,regular_price,member_price,max_capacity)
      values(eid,coalesce(s->>'name',''),candidate,'draft',null,null,null,null);
  end if;
  update public.events set
    working_document=p_document,working_revision=p_revision+1,
    legacy_draft_ids=case when p_id<>eid and not p_id=any(legacy_draft_ids) then array_append(legacy_draft_ids,p_id) else legacy_draft_ids end,
    event_type=coalesce(s->>'event_type','regular')::public.event_type,
    teams_enabled=coalesce((s->>'teams_enabled')::boolean,false),
    min_team_size=public.draft_event_integer(s->>'min_team_size',1),
    max_team_size=case when public.draft_event_integer(s->>'max_team_size',1)<public.draft_event_integer(s->>'min_team_size',1) then null else public.draft_event_integer(s->>'max_team_size',1) end,
    team_deadline=public.draft_event_timestamp(s->>'team_deadline'),
    marketing_url=case when s->>'marketing_mode'='external' and public.safe_event_content_url(s->>'marketing_url') then s->>'marketing_url' end,
    location_type=coalesce(s #>> '{date_location,location,type}',e.location_type::text,'in_person')::public.event_location_type,
    location_building=case when s #>> '{date_location,audience}'='going' then s #>> '{date_location,location,public_summary}' when s #>> '{date_location,location,type}'='online' then 'Online' else coalesce(s #>> '{date_location,location,building}',nullif(s->>'location_building','')) end,
    location_room=case when s #>> '{date_location,audience}'='going' or s #>> '{date_location,location,type}'='online' then null else coalesce(s #>> '{date_location,location,room}',nullif(s->>'location_room','')) end,
    location_address=case when s #>> '{date_location,audience}'='going' or s #>> '{date_location,location,type}'='online' then null else s #>> '{date_location,location,address}' end,
    location_address_url=case when s #>> '{date_location,audience}'='going' or s #>> '{date_location,location,type}'='online' then null else coalesce(s #>> '{date_location,location,map_url}',nullif(s->>'location_address_url','')) end,
    name=coalesce(s->>'name',''),description=nullif(s->>'description',''),short_description=nullif(s->>'short_description',''),
    description_rich=nullif(s->'description_rich','null'::jsonb),slug=candidate,configured_slug=candidate,configured_slug_edited=edited,
    image_url=nullif(s->>'image_url',''),header_image_url=nullif(s->>'header_image_url',''),
    header_colour=case when nullif(s->>'header_image_url','') is null then nullif(s->>'header_colour','') end,
    event_colour=nullif(s->>'event_colour',''),max_capacity=capacity::integer,
    configured_pricing_mode=case when amount is not null then s->>'pricing_mode' end,
     configured_price=case when amount is not null then amount end,
     tier_prices=tier_amounts,
     configured_marketing_mode=case when s->>'marketing_mode' <> 'external' then s->>'marketing_mode' when public.safe_event_content_url(s->>'marketing_url') then 'external' end,
     configured_marketing_url=case when public.safe_event_content_url(s->>'marketing_url') then s->>'marketing_url' end,
     regular_price=amount,member_price=0,
    starts_at=public.draft_event_timestamp(s->>'starts_at'),ends_at=public.draft_event_timestamp(s->>'ends_at'),
    registration_opens_at=public.draft_event_timestamp(s->>'registration_opens_at'),registration_closes_at=public.draft_event_timestamp(s->>'registration_closes_at'),
    requires_application=coalesce((s->>'requires_application')::boolean,false),
    mentors_enabled=coalesce((s->>'mentors_enabled')::boolean,false),sponsors_enabled=coalesce((s->>'sponsors_enabled')::boolean,false),
    agenda_enabled=coalesce((s->>'agenda_enabled')::boolean,false),is_featured=coalesce((s->>'is_featured')::boolean,false)
  where id=eid returning * into e;
  select id into mirror_id from public.admin_event_drafts where event_id=eid and not materialized;
    insert into public.admin_event_drafts(id,event_id,document,revision,event_revision,materialized)
     values(coalesce(mirror_id,p_id),eid,p_document,e.working_revision,e.revision,false)
     on conflict(id) do update set document=excluded.document,revision=excluded.revision,event_revision=excluded.event_revision,event_id=excluded.event_id,materialized=false,updated_at=now();
     r:=jsonb_build_object('id',p_id,'event_id',eid,'revision',e.working_revision,'event_revision',e.revision,'document',e.working_document);
  if p_operation_id is not null then insert into public.admin_event_mutations(id,request,result) values(p_operation_id,req,r); end if;
  return r;
end $function$;

-- Convert what is left. Triggers are off so ended and canceled events convert
-- too, and no open editor sees a new revision.
alter table public.events disable trigger user;
update public.events set
  configured_pricing_mode = case when regular_price is null then null when regular_price = 0 then 'free' else 'paid' end,
  configured_price = regular_price,
  member_price = case when regular_price is null then member_price else 0 end,
  tier_prices = '{}',
  pricing_policy = 'figma'
where pricing_policy <> 'figma';
alter table public.events enable trigger user;

alter table public.events alter column pricing_policy set default 'figma';
alter table public.events drop constraint events_pricing_policy_check;
alter table public.events add constraint events_pricing_policy_check check (pricing_policy = 'figma');

comment on column public.events.pricing_policy is
  'Unused: always figma. Kept for the previous deployment; drop it in a later migration.';
comment on column public.events.tier_prices is
  'Member ticket prices in dollars, keyed by membership_types.id. A missing key pays member_price (0). Empty on free events.';
