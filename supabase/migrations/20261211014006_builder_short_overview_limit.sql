-- Let the builder publish a short overview of up to 120 characters.
--
-- 20261121181922_short_overview_limit raised the short overview limit from 50
-- to 120 in the builder UI (SHORT_OVERVIEW_MAX_LENGTH) and in the
-- guard_event_publication_readiness trigger, but
-- 20261124153406_flatten_event_save_functions then recreated
-- save_admin_event_builder with the old `> 50` check, so publishing an event
-- whose overview is 51-120 characters failed with "Overview exceeds its
-- character limit."
--
-- This recreates the function exactly as 20261124153406 defined it, with that
-- one check raised to 120. `create or replace` keeps its owner and grants
-- (service_role only).

create or replace function public.save_admin_event_builder(
  p_event_id uuid,
  p_draft_id uuid,
  p_draft_revision integer,
  p_event jsonb,
  p_slug text,
  p_expected_image_url text,
  p_expected_header_image_url text,
  p_check_in_sessions jsonb,
  p_application_questions jsonb,
  p_mentors jsonb,
  p_sponsors jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_first_start timestamptz;
  v_last_end timestamptz;
  v_event public.events;
  v_event_id uuid := p_event_id;
  v_operation_id uuid;
  v_receipt public.admin_event_mutations;
  v_request jsonb;
  v_expected jsonb;
  v_base text;
  v_candidate text;
  v_suffix text;
  v_counter integer := 0;
  v_canonical text;
  v_saved public.events;
  v_result jsonb;
begin
  -- An agenda (version 2 dates) sets the event's envelope from its items.
  if p_event #>> '{_date_location,version}' = '2' then
    select min(public.agenda_pacific_instant(d->>'date', i->>'start')),
      max(public.agenda_pacific_instant(i->>'end_date', i->>'end'))
    into v_first_start, v_last_end
    from jsonb_array_elements(p_event #> '{_date_location,dates}') d
    cross join lateral jsonb_array_elements(d->'items') i;
    p_event := p_event || jsonb_build_object('starts_at', v_first_start, 'ends_at', v_last_end);
  end if;

  -- The scheduler takes this advisory lock before event rows. Take it before
  -- any row lock here as well, replays included.
  perform pg_catalog.pg_advisory_xact_lock(20270101, 13);

  if not exists (select 1 from public.admin_event_mutations where id = (p_event->>'_operation_id')::uuid)
     and exists (
       select 1 from public.events
       where canceled_at is not null
         and (id = p_event_id or id = p_draft_id or p_draft_id = any(legacy_draft_ids))
     ) then
    raise exception 'This event is canceled. Only links and resources can be updated.' using hint = 'EVENT_HISTORY_LOCKED';
  end if;

  -- The operation id keys the durable receipt that answers a retried request
  -- whose response was lost. A draft without one gets a key derived from its
  -- revision.
  v_operation_id := (p_event->>'_operation_id')::uuid;
  if v_operation_id is not null then
    select * into v_receipt from public.admin_event_mutations where id = v_operation_id;
  end if;
  if p_draft_id is not null then
    v_operation_id := coalesce((p_event->>'_operation_id')::uuid, md5('legacy-event-builder:' || p_draft_id || ':' || p_draft_revision)::uuid);
    p_event := p_event || jsonb_build_object('_operation_id', v_operation_id);
    select * into v_receipt from public.admin_event_mutations where id = v_operation_id;
    select * into v_event from public.events
    where id = coalesce(p_event_id, p_draft_id) or p_draft_id = any(legacy_draft_ids) for update;
    if not found then raise exception 'Draft not found.'; end if;
    v_event_id := v_event.id;
    if v_event.working_document is not null and v_event.working_revision <> p_draft_revision and v_receipt.id is null then
      raise exception 'DRAFT_CONFLICT';
    end if;
    if p_event_id is null then
      if v_receipt.id is not null then
        p_event := p_event || jsonb_build_object('_expected_revision', v_receipt.request #> '{event,_expected_revision}');
        p_expected_image_url := v_receipt.request->>'image';
        p_expected_header_image_url := v_receipt.request->>'header';
      elsif v_event.working_document is not null then
        p_event := p_event || jsonb_build_object('_expected_revision', v_event.revision);
        p_expected_image_url := v_event.image_url;
        p_expected_header_image_url := v_event.header_image_url;
      end if;
    end if;
  end if;
  if v_event_id is not null then
    select * into v_event from public.events where id = v_event_id for update;
  end if;

  -- An unscheduled draft's working document may hold settings this request
  -- leaves out; refuse rather than publish without them.
  if v_receipt.id is null and v_event.working_document is not null then
    if v_event.working_document #> '{formState,content}' is not null and v_event.working_document #> '{formState,content}' <> 'null'::jsonb
      and (p_event->'_content' is null or p_event->'_content' = 'null'::jsonb) then
      raise exception 'Reload saved people and resources before publishing.' using hint = 'EVENT_CONTENT_INVALID';
    end if;
    if v_event.working_document #> '{formState,date_location}' is not null and v_event.working_document #> '{formState,date_location}' <> 'null'::jsonb
      and (p_event->'_date_location' is null or p_event->'_date_location' = 'null'::jsonb) then
      raise exception 'Reload saved dates and locations before publishing.' using hint = 'EVENT_SETTINGS_CONFLICT';
    end if;
    if (nullif(v_event.working_document #>> '{formState,decisions_release_at}', '') is not null or nullif(v_event.working_document #>> '{formState,confirmation_deadline}', '') is not null)
      and (p_event->'_application_timing' is null or p_event->'_application_timing' = 'null'::jsonb) then
      raise exception 'Reload saved application timing before publishing.' using hint = 'EVENT_SETTINGS_CONFLICT';
    end if;
  end if;

  -- An unedited page URL follows the name until the event is first published.
  if p_event->>'configured_slug_edited' = 'false' then
    if v_receipt.id is not null and v_receipt.request #> '{event,configured_slug}' is not null then
      p_event := jsonb_set(p_event, '{configured_slug}', v_receipt.request #> '{event,configured_slug}');
    elsif v_event.first_published_at is null then
      v_base := rtrim(left(btrim(regexp_replace(lower(btrim(coalesce(p_event->>'name', v_event.name, ''))), '[^a-z0-9]+', '-', 'g'), '-'), 100), '-');
      if v_base = '' then v_base := coalesce(v_event.slug, 'event'); end if;
      if v_base in ('new', 'create', 'create-new', 'admin', 'api', 'auth', 'portal', 'events', 'drafts', 'dev', 'settings') then
        v_base := v_base || '-event';
      end if;
      v_candidate := v_base;
      v_suffix := substring(v_event.slug from '-[0-9]+$');
      if v_suffix is not null and v_event.slug = rtrim(left(v_base, 100 - length(v_suffix)), '-') || v_suffix then
        v_candidate := v_event.slug;
      end if;
      loop
        exit when not exists(select 1 from public.event_url_claims where slug = v_candidate and event_id is distinct from v_event_id)
          and not exists(select 1 from public.events where slug = v_candidate and id is distinct from v_event_id);
        v_counter := v_counter + 1;
        v_suffix := '-' || v_counter;
        v_candidate := rtrim(left(v_base, 100 - length(v_suffix)), '-') || v_suffix;
      end loop;
      p_event := jsonb_set(p_event, '{configured_slug}', to_jsonb(v_candidate));
      if v_event_id is null then p_slug := v_candidate; end if;
    end if;
  end if;

  -- Saving through the builder ends the event's draft working document.
  p_event := p_event || jsonb_build_object('working_document', null);

  -- The receipt's request, built as the save functions before this one built
  -- it, so a retry they recorded still matches.
  v_request := jsonb_build_object('event_id', v_event_id, 'draft_id', null::uuid, 'draft_revision', 0,
    'event', p_event, 'image', p_expected_image_url, 'header', p_expected_header_image_url,
    'sessions', p_check_in_sessions, 'questions', p_application_questions, 'mentors', p_mentors, 'sponsors', p_sponsors);

  if v_receipt.id is not null then
    if v_receipt.request <> v_request then
      raise exception 'This retry differs from the original request. Review the saved event before saving again.' using hint = 'EVENT_REVISION_CONFLICT';
    end if;
    v_result := v_receipt.result;
  else
    if v_event_id is not null then
      select * into v_event from public.events where id = v_event_id for update;
      if not found then raise exception 'This event no longer exists.' using hint = 'EVENT_REVISION_CONFLICT'; end if;
      if p_event ? '_expected_revision' and v_event.revision <> (p_event->>'_expected_revision')::integer then
        raise exception 'This event changed in another tab. Your edits are still here. Reload the saved event before updating.' using hint = 'EVENT_REVISION_CONFLICT';
      end if;
      if public.event_has_ended(v_event) then
        raise exception 'This event has ended. Only links and resources can be updated.' using hint = 'EVENT_HISTORY_LOCKED';
      end if;
    end if;
    p_event := p_event - '_operation_id' - '_expected_revision';

    -- Publication: the status and schedule this form loaded with must still
    -- hold, and a published or scheduled event needs its required fields.
    v_expected := p_event->'_expected_publication';
    if v_event_id is not null and v_expected is not null and v_expected <> 'null'::jsonb
      and (v_event.status::text, v_event.publish_at) is distinct from (v_expected->>'status', (v_expected->>'publish_at')::timestamptz) then
      raise exception 'The publication status or schedule changed elsewhere. Reload before saving; your edits are still here.' using hint = 'EVENT_PUBLICATION_CONFLICT';
    end if;
    if p_event->>'status' = 'active' or nullif(p_event->>'publish_at', '') is not null then
      if btrim(coalesce(p_event->>'name', '')) = '' then raise exception 'Event name is required.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if btrim(coalesce(p_event->>'short_description', '')) = '' then raise exception 'Short description is required.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if coalesce(p_event->>'configured_marketing_mode', 'hosted') <> 'disabled' and btrim(coalesce(p_event->>'description', '')) = '' then raise exception 'Description is required.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if length(p_event->>'short_description') > 120 or length(p_event->>'description') > 3000 then raise exception 'Overview exceeds its character limit.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if p_event->>'starts_at' is null or p_event->>'ends_at' is null then raise exception 'Event start and end dates and times are required.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if (p_event->>'starts_at')::timestamptz >= (p_event->>'ends_at')::timestamptz then raise exception 'Event end time must be after the start time.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if p_event->>'max_capacity' is null or (p_event->>'max_capacity')::numeric < 0 or (p_event->>'max_capacity')::numeric <> trunc((p_event->>'max_capacity')::numeric) then raise exception 'Capacity must be a nonnegative whole number.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if (p_event->>'requires_application')::boolean and jsonb_array_length(coalesce(p_application_questions, '[]')) = 0 then raise exception 'Applications require at least one valid question before publication.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
      if nullif(p_event->>'publish_at', '') is not null and nullif(p_event->>'registration_closes_at', '') is not null and (p_event->>'publish_at')::timestamptz >= (p_event->>'registration_closes_at')::timestamptz then raise exception 'Publish time must be before registration closes.' using hint = 'EVENT_PUBLICATION_INVALID'; end if;
    end if;
    p_event := p_event - '_expected_publication';

    -- A header the form didn't change is left alone, so a stale tab cannot
    -- revert a replacement made elsewhere; changing it requires the row to
    -- still hold the header this form loaded with.
    if v_event_id is not null then
      if p_event ? 'header_image_url' and (p_event->>'header_image_url') is distinct from p_expected_header_image_url then
        if v_event.header_image_url is distinct from p_expected_header_image_url then raise exception 'EVENT_IMAGE_CONFLICT'; end if;
      elsif v_event.header_image_url is distinct from p_expected_header_image_url then
        p_event := p_event - 'header_image_url' - 'header_colour';
      end if;
    end if;

    v_result := public.save_admin_event_atomically(v_event_id, p_event, p_slug, p_expected_image_url,
      p_check_in_sessions, p_application_questions, p_mentors, p_sponsors);

    -- Report the saved lifecycle and revision.
    select * into v_saved from public.events where id = (v_result->>'id')::uuid;
    v_result := v_result || jsonb_build_object('publication', jsonb_build_object(
      'id', v_saved.id, 'name', v_saved.name, 'status', v_saved.status,
      'publish_at', v_saved.publish_at, 'registration_opens_at', v_saved.registration_opens_at,
      'registration_closes_at', v_saved.registration_closes_at));
    v_result := v_result || jsonb_build_object('revision', v_saved.revision);
    if v_operation_id is not null then
      insert into public.admin_event_mutations(id, request, result) values(v_operation_id, v_request, v_result);
    end if;
  end if;

  update public.admin_event_drafts set materialized = true, updated_at = now() where event_id = (v_result->>'id')::uuid;
  select slug into v_canonical from public.events where id = (v_result->>'id')::uuid;
  v_canonical := coalesce(v_canonical, v_result->>'page_slug', v_receipt.result->>'page_slug');
  v_result := v_result || jsonb_build_object('page_slug', v_canonical);
  if v_operation_id is not null then
    update public.admin_event_mutations set result = v_result where id = v_operation_id;
  end if;
  return v_result;
end;
$function$;
