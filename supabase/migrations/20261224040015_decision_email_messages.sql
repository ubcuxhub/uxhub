-- Custom messages in decision emails (docs/event-states.md, "Application
-- emails").
--
-- UX Hub execs can add a message to an event's accepted, waitlisted and
-- rejected emails. Everything else in those emails stays fixed.
--
-- 1. `event_application_settings.decision_messages`: an object keyed by
--    decision, each value null or the allowlisted rich text blocks of
--    src/lib/event-description.ts. The app validates the blocks when it saves
--    and again when it sends; the table is staff-read, service-role-write.
-- 2. `save_admin_event_atomically` stores it from `_application_timing`. This
--    recreates the function exactly as 20261124153406 defined it, plus that
--    one update. `create or replace` keeps its owner and grants.
-- 3. `claim_application_emails` also returns the message for the email it
--    claimed. A new return column needs a drop, so the grants are repeated.
--
-- Backward compatible: the deployed code sends no `decision_messages`, which
-- leaves the column alone, and ignores the extra column it gets back.

-- 1. Messages -----------------------------------------------------------------

alter table public.event_application_settings
  add column decision_messages jsonb not null default '{}'::jsonb,
  add constraint decision_messages_object check (jsonb_typeof(decision_messages) = 'object');

-- 2. Saving -------------------------------------------------------------------

create or replace function public.save_admin_event_atomically(
  p_event_id uuid,
  p_event jsonb,
  p_slug text,
  p_expected_image_url text,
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
  -- People and resources (`_content`).
  v_content jsonb := p_event->'_content';
  v_content_revision integer;
  v_section jsonb;
  v_entry jsonb;
  v_link jsonb;
  v_section_id uuid;
  v_entry_id uuid;
  v_position integer;
  v_section_position integer := 0;
  v_mentor public.mentors;
  v_sponsor public.sponsors;
  v_item_links jsonb;
  -- Dates, locations and the agenda (`_date_location`).
  v_config jsonb := p_event->'_date_location';
  v_existing public.event_date_location_settings;
  v_day jsonb;
  v_item jsonb;
  v_location jsonb;
  v_day_location jsonb;
  v_days jsonb := '[]';
  v_items jsonb;
  v_sessions jsonb := '[]';
  v_index integer := 0;
  v_key uuid;
  v_all_keys uuid[] := '{}';
  v_day_ids uuid[] := '{}';
  v_item_ids uuid[] := '{}';
  v_session_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_first_start timestamptz;
  v_last_end timestamptz;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_item_start timestamptz;
  v_item_end timestamptz;
  -- The event row and its child lists.
  v_event_id uuid;
  v_columns text;
  v_image_changed boolean;
  v_saved_sessions jsonb;
  v_saved_questions jsonb;
  v_mentor_section_id uuid;
  v_timing jsonb;
  v_saved public.events;
  v_result jsonb;
begin
  if p_event_id is not null then
    perform 1 from public.events where id = p_event_id for update;
  end if;

  -- 1. People and resources. When the builder's content editor sends
  -- `_content`, it owns the event's people sections, sponsors and links,
  -- written after the event below. Until then the event keeps its current
  -- mentor and sponsor links.
  if v_content is not null then
    perform public.validate_event_content(v_content);
    if p_event_id is not null then
      select revision into v_content_revision
      from public.event_content_settings where event_id = p_event_id;
      if coalesce(v_content_revision, 0) <> coalesce((v_content->>'revision')::integer, 0) then
        raise exception 'People or resources changed in another tab. Reload before saving.' using hint = 'EVENT_CONTENT_INVALID';
      end if;
    end if;
    select coalesce(jsonb_agg(mentor_id order by sort_order), '[]') into p_mentors
    from public.event_mentors
    where event_id = p_event_id
      and section_id in (
        select id from public.event_people_sections
        where event_id = p_event_id and lower(btrim(title)) = 'mentors'
      );
    select coalesce(jsonb_agg(sponsor_id order by sort_order), '[]') into p_sponsors
    from public.event_sponsors where event_id = p_event_id;
    p_event := (p_event - '_content') || jsonb_build_object(
      'mentors_enabled', exists(select 1 from jsonb_array_elements(v_content->'sections') s where s->>'kind' <> 'Sponsors'),
      'sponsors_enabled', exists(select 1 from jsonb_array_elements(v_content->'sections') s where s->>'kind' = 'Sponsors'));
  end if;

  begin
    if p_event_id is not null then
      select * into v_existing from public.event_date_location_settings where event_id = p_event_id;
    end if;

    -- 2. Dates and locations: validate the settings and derive the event's
    -- envelope, location columns and check-in sessions from them.
    if v_config->>'version' = '2' then
      -- The agenda: days of items, each item optionally checked in.
      if coalesce((p_event->>'_date_revision')::integer, 0) <> coalesce(v_existing.revision, 0) then
        raise exception 'Agenda changed in another tab. Reload before saving.' using hint = 'EVENT_SETTINGS_CONFLICT';
      end if;
      if coalesce(v_config->>'audience', '') not in ('everyone', 'going') or jsonb_typeof(v_config->'dates') is distinct from 'array'
        or jsonb_array_length(v_config->'dates') not between 1 and 100 then
        raise exception 'Add valid agenda days and locations.' using hint = 'EVENT_SETTINGS_CONFLICT';
      end if;
      for v_day in select value from jsonb_array_elements(v_config->'dates') loop
        v_key := (v_day->>'key')::uuid;
        if v_key is null or v_key = any(v_all_keys) or coalesce(btrim(v_day->>'label'), '') = '' or jsonb_typeof(v_day->'items') is distinct from 'array' or jsonb_array_length(v_day->'items') not between 1 and 500 then
          raise exception 'Every day needs its own identity, a label and at least one item.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        v_all_keys := array_append(v_all_keys, v_key);
        v_day_ids := array_append(v_day_ids, v_key);
        if exists(select 1 from public.event_agenda_days where id = v_key and event_id is distinct from p_event_id) then
          raise exception 'Agenda day belongs to another event.';
        end if;
        v_day_start := null;
        v_day_end := null;
        v_items := '[]';
        v_day_location := v_day->'location';
        for v_location in select v_day_location union all select value->'location' from jsonb_array_elements(v_day->'items') where value->'location' <> 'null'::jsonb loop
          if coalesce(v_location->>'type', '') not in ('in_person', 'online', 'hybrid') then
            raise exception 'Choose a day or item location type.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
          if v_location->>'type' <> 'online' and (coalesce(btrim(v_location->>'building'), '') = '' or coalesce(btrim(v_location->>'address'), '') = '') then
            raise exception 'In-person locations require a building and street address.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
          if v_location->>'type' <> 'in_person' and coalesce(btrim(v_location->>'meeting_url'), '') = '' then
            raise exception 'Online locations require a meeting link.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
          if v_config->>'audience' = 'going' and coalesce(btrim(v_location->>'public_summary'), '') = '' then
            raise exception 'Add a public location summary for each restricted location.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
          if (v_location->>'type' <> 'online' and coalesce(v_location->>'map_url', '') <> '' and (v_location->>'map_url') !~* '^https?://[^/[:space:]]+')
            or (v_location->>'type' <> 'in_person' and coalesce(v_location->>'meeting_url', '') <> '' and (v_location->>'meeting_url') !~* '^https?://[^/[:space:]]+') then
            raise exception 'Enter valid HTTP or HTTPS location links.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
        end loop;
        for v_item in select value from jsonb_array_elements(v_day->'items') loop
          v_key := (v_item->>'key')::uuid;
          if v_key is null or v_key = any(v_all_keys) or coalesce(btrim(v_item->>'label'), '') = '' or jsonb_typeof(v_item->'check_in') is distinct from 'boolean' then
            raise exception 'Every agenda item needs its own identity, label and check-in setting.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
          v_all_keys := array_append(v_all_keys, v_key);
          v_item_ids := array_append(v_item_ids, v_key);
          if exists(
            select 1 from public.event_agenda_items i join public.event_agenda_days d on d.id = i.event_agenda_day_id
            where i.id = v_key and (d.event_id is distinct from p_event_id or d.id <> (v_day->>'key')::uuid)
          ) then
            raise exception 'Agenda item belongs to another day or event.';
          end if;
          v_item_start := public.agenda_pacific_instant(v_day->>'date', v_item->>'start');
          v_item_end := public.agenda_pacific_instant(v_item->>'end_date', v_item->>'end');
          if v_item_end <= v_item_start then
            raise exception 'Item end must be after its start.' using hint = 'EVENT_SETTINGS_CONFLICT';
          end if;
          v_day_start := least(v_day_start, v_item_start);
          v_day_end := greatest(v_day_end, v_item_end);
          v_item := v_item || jsonb_build_object('start_time', v_item_start, 'end_time', v_item_end);
          if (v_item->>'check_in')::boolean then
            v_sessions := v_sessions || jsonb_build_array(jsonb_build_object('id', v_item->'session_id', 'name', v_item->>'label', 'start_time', v_item_start, 'end_time', v_item_end));
          end if;
          v_items := v_items || jsonb_build_array(v_item);
        end loop;
        v_first_start := least(v_first_start, v_day_start);
        v_last_end := greatest(v_last_end, v_day_end);
        v_days := v_days || jsonb_build_array(v_day || jsonb_build_object('items', v_items, 'start_time', v_day_start, 'end_time', v_day_end));
      end loop;
      v_config := v_config || jsonb_build_object('dates', v_days, 'location', v_days->0->'location');
      v_location := v_config->'location';
      p_event := p_event || jsonb_build_object('starts_at', v_first_start, 'ends_at', v_last_end,
        'location_type', v_location->>'type',
        'location_building', case when v_config->>'audience' = 'going' then v_location->>'public_summary' when v_location->>'type' = 'online' then 'Online' else v_location->>'building' end,
        'location_room', case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'room', '') end,
        'location_address', case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'address', '') end,
        'location_address_url', case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'map_url', '') end);
      p_check_in_sessions := v_sessions;
      if p_event_id is not null then
        -- Write before the events trigger checks the derived envelope.
        insert into public.event_date_location_settings values(p_event_id, v_config, coalesce(v_existing.revision, 0) + 1)
        on conflict(event_id) do update set document = excluded.document, revision = excluded.revision;
      end if;
    elsif v_config is not null and v_config <> 'null'::jsonb then
      -- Version 1 settings: a list of dates, each one check-in session.
      if coalesce((p_event->>'_date_revision')::integer, 0) <> coalesce(v_existing.revision, 0) then
        raise exception 'Dates or locations changed in another tab. Reload before saving.' using hint = 'EVENT_SETTINGS_CONFLICT';
      end if;
      if coalesce(v_config->>'audience', '') not in ('everyone', 'going') or coalesce(jsonb_typeof(v_config->'dates'), '') <> 'array'
        or jsonb_array_length(v_config->'dates') not between 1 and 100 then
        raise exception 'Add valid event dates and location settings.' using hint = 'EVENT_SETTINGS_CONFLICT';
      end if;
      for v_location in select v_config->'location' union all
        select value->'location' from jsonb_array_elements(v_config->'dates') where value->'location' <> 'null'::jsonb
      loop
        if coalesce(v_location->>'type', '') not in ('in_person', 'online', 'hybrid') then
          raise exception 'Choose a location type.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        if v_location->>'type' <> 'online' and (coalesce(btrim(v_location->>'building'), '') = '' or coalesce(btrim(v_location->>'address'), '') = '') then
          raise exception 'In-person locations require a building and street address.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        if v_location->>'type' <> 'in_person' and coalesce(btrim(v_location->>'meeting_url'), '') = '' then
          raise exception 'Online locations require a meeting link.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        if v_config->>'audience' = 'going' and coalesce(btrim(v_location->>'public_summary'), '') = '' then
          raise exception 'Add a public location summary for each restricted location.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        if (v_location->>'type' <> 'online' and coalesce(v_location->>'map_url', '') <> '' and (v_location->>'map_url') !~* '^https?://[^/[:space:]]+')
          or (v_location->>'type' <> 'in_person' and coalesce(v_location->>'meeting_url', '') <> '' and (v_location->>'meeting_url') !~* '^https?://[^/[:space:]]+') then
          raise exception 'Enter a valid HTTP or HTTPS location link.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
      end loop;
      for v_item in select value from jsonb_array_elements(v_config->'dates') loop
        v_start := (v_item->>'start_time')::timestamptz;
        v_end := (v_item->>'end_time')::timestamptz;
        if v_start is null or v_end is null or v_start >= v_end then
          raise exception 'Every event date requires an end after its start.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        v_sessions := v_sessions || jsonb_build_array(jsonb_build_object('id', v_item->'session_id', 'name', coalesce(nullif(v_item->>'label', ''), v_item->>'date'), 'start_time', v_start, 'end_time', v_end));
      end loop;
      if p_event_id is not null then
        if exists(
          select 1 from public.check_in_sessions session
          where event_id = p_event_id and start_time <= now()
            and not exists(select 1 from jsonb_array_elements(v_sessions) item where (item->>'id')::uuid = session.id)
        ) then
          raise exception 'A started event date cannot be removed.' using hint = 'EVENT_SETTINGS_CONFLICT';
        end if;
        -- Write before the events trigger checks the derived envelope.
        insert into public.event_date_location_settings(event_id, document, revision)
        values(p_event_id, v_config, coalesce(v_existing.revision, 0) + 1)
        on conflict(event_id) do update set document = excluded.document, revision = excluded.revision;
      end if;
      select min((item->>'start_time')::timestamptz), max((item->>'end_time')::timestamptz)
      into v_start, v_end from jsonb_array_elements(v_sessions) item;
      v_location := v_config->'location';
      p_event := p_event || jsonb_build_object('starts_at', v_start, 'ends_at', v_end,
        'location_type', v_location->>'type',
        'location_building', case when v_config->>'audience' = 'going' then v_location->>'public_summary' when v_location->>'type' = 'online' then 'Online' else v_location->>'building' end,
        'location_room', case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'room', '') end,
        'location_address', case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'address', '') end,
        'location_address_url', case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'map_url', '') end);
      p_check_in_sessions := v_sessions;
    elsif v_existing.event_id is not null then
      -- Old clients cannot overwrite protected settings or their derived windows.
      if (p_event ? 'location_building' or p_event ? 'location_room' or p_event ? 'location_address_url') or p_check_in_sessions is distinct from (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'start_time', start_time, 'end_time', end_time) order by start_time), '[]')
        from public.check_in_sessions where event_id = p_event_id
      ) then
        raise exception 'Reload the event form before editing dates or locations.' using hint = 'EVENT_SETTINGS_CONFLICT';
      end if;
    end if;

    -- 3. The event row. The payload's keys that name a writable events
    -- column, quoted. id and updated_at are the table's own; slug is set
    -- once, on create.
    select string_agg(pg_catalog.quote_ident(attribute.attname), ', ' order by attribute.attnum)
    into v_columns
    from pg_catalog.pg_attribute attribute
    where attribute.attrelid = 'public.events'::pg_catalog.regclass
      and attribute.attnum > 0
      and not attribute.attisdropped
      and attribute.attname not in ('id', 'slug', 'updated_at', 'image_url')
      and p_event ? attribute.attname;

    if p_event_id is null then
      -- jsonb_populate_record casts each value to its column's type.
      execute format(
        'insert into public.events (%1$s) '
        'select %1$s from pg_catalog.jsonb_populate_record(null::public.events, $1) '
        'returning id',
        concat_ws(', ', v_columns, 'slug', case when p_event ? 'image_url' then 'image_url' end)
      )
      into v_event_id
      using p_event || jsonb_build_object('slug', p_slug);
    else
      v_image_changed := p_event ? 'image_url'
        and (p_event ->> 'image_url') is distinct from p_expected_image_url;

      -- A save that leaves the cover alone leaves the column alone too: writing
      -- the loaded value back would revert a replacement made elsewhere to a URL
      -- whose object that replacement already deleted. Changing the cover
      -- deletes the old object, so that write is conditional on the row still
      -- holding the image this form loaded with.
      execute format(
        'update public.events event set %s '
        'image_url = case when $2 then $1 ->> ''image_url'' else event.image_url end '
        'where event.id = $3 '
        '  and (not $2 or event.image_url is not distinct from $4) '
        'returning event.id',
        case
          when v_columns is null then ''
          else format(
            '(%1$s) = (select %1$s from pg_catalog.jsonb_populate_record(null::public.events, $1)), ',
            v_columns
          )
        end
      )
      into v_event_id
      using p_event, v_image_changed, p_event_id, p_expected_image_url;

      if v_event_id is null then
        if exists (select 1 from public.events where id = p_event_id) then
          -- Matched by the caller, which turns it into a reload prompt.
          raise exception 'EVENT_IMAGE_CONFLICT';
        end if;

        raise exception 'Event not found.';
      end if;
    end if;

    v_saved_sessions := public.save_event_check_in_sessions(v_event_id, p_check_in_sessions);
    v_saved_questions := public.save_event_application_questions(v_event_id, p_application_questions);

    if jsonb_array_length(coalesce(p_mentors, '[]'::jsonb)) <> (
      select count(distinct mentor_id)
      from jsonb_array_elements_text(coalesce(p_mentors, '[]'::jsonb)) as mentor(mentor_id)
    ) then
      raise exception 'The same mentor cannot be selected more than once.';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(coalesce(p_mentors, '[]'::jsonb)) as selected(mentor_id)
      left join public.mentors mentor on mentor.id = selected.mentor_id::uuid
      where mentor.id is null
    ) then
      raise exception 'A selected mentor was not found.';
    end if;

    -- p_mentors is the event's Mentors section, made on first use and placed
    -- after any other. Sections it doesn't know, like Judges, are left alone.
    select section.id
    into v_mentor_section_id
    from public.event_people_sections section
    where section.event_id = v_event_id
      and lower(btrim(section.title)) = 'mentors';

    if v_mentor_section_id is null
      and jsonb_array_length(coalesce(p_mentors, '[]'::jsonb)) > 0 then
      insert into public.event_people_sections (event_id, title, sort_order)
      select v_event_id, 'Mentors', coalesce(max(section.sort_order) + 1, 0)
      from public.event_people_sections section
      where section.event_id = v_event_id
      returning id into v_mentor_section_id;
    end if;

    insert into public.event_mentors (event_id, section_id, mentor_id, sort_order)
    select v_event_id, v_mentor_section_id, selected.mentor_id::uuid, selected.ordinality - 1
    from jsonb_array_elements_text(coalesce(p_mentors, '[]'::jsonb))
      with ordinality as selected(mentor_id, ordinality)
    on conflict (section_id, mentor_id)
    do update set sort_order = excluded.sort_order;

    delete from public.event_mentors event_mentor
    where event_mentor.section_id = v_mentor_section_id
      and not exists (
        select 1
        from jsonb_array_elements_text(coalesce(p_mentors, '[]'::jsonb)) as selected(mentor_id)
        where selected.mentor_id::uuid = event_mentor.mentor_id
      );

    if jsonb_array_length(coalesce(p_sponsors, '[]'::jsonb)) <> (
      select count(distinct sponsor_id)
      from jsonb_array_elements_text(coalesce(p_sponsors, '[]'::jsonb)) as sponsor(sponsor_id)
    ) then
      raise exception 'The same sponsor cannot be selected more than once.';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(coalesce(p_sponsors, '[]'::jsonb)) as selected(sponsor_id)
      left join public.sponsors sponsor on sponsor.id = selected.sponsor_id::uuid
      where sponsor.id is null
    ) then
      raise exception 'A selected sponsor was not found.';
    end if;

    insert into public.event_sponsors (event_id, sponsor_id, sort_order)
    select v_event_id, selected.sponsor_id::uuid, selected.ordinality - 1
    from jsonb_array_elements_text(coalesce(p_sponsors, '[]'::jsonb))
      with ordinality as selected(sponsor_id, ordinality)
    on conflict (event_id, sponsor_id)
    do update set sort_order = excluded.sort_order;

    delete from public.event_sponsors event_sponsor
    where event_sponsor.event_id = v_event_id
      and not exists (
        select 1
        from jsonb_array_elements_text(coalesce(p_sponsors, '[]'::jsonb)) as selected(sponsor_id)
        where selected.sponsor_id::uuid = event_sponsor.sponsor_id
      );

    v_result := jsonb_build_object('id', v_event_id) || v_saved_sessions || v_saved_questions;

    -- 4. Dates and locations, now that the event and its check-in sessions
    -- exist: the agenda rows, and the settings with each session's id.
    if v_config->>'version' = '2' then
      v_days := '[]';
      for v_day in select value from jsonb_array_elements(v_config->'dates') loop
        insert into public.event_agenda_days(id, event_id, date, title, starts_at, ends_at)
        values((v_day->>'key')::uuid, v_event_id, (v_day->>'date')::date, v_day->>'label', (v_day->>'start_time')::timestamptz, (v_day->>'end_time')::timestamptz)
        on conflict(id) do update set date = excluded.date, title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at;
        v_items := '[]';
        for v_item in select value from jsonb_array_elements(v_day->'items') loop
          v_location := case when v_item->'location' is null or v_item->'location' = 'null'::jsonb then v_day->'location' else v_item->'location' end;
          insert into public.event_agenda_items(id, event_agenda_day_id, title, start_time, end_time, starts_at, ends_at, description, check_in, building, room)
          values((v_item->>'key')::uuid, (v_day->>'key')::uuid, v_item->>'label', (v_item->>'start')::time, (v_item->>'end')::time, (v_item->>'start_time')::timestamptz, (v_item->>'end_time')::timestamptz, coalesce(v_item->>'description', ''), (v_item->>'check_in')::boolean,
            case when v_config->>'audience' = 'going' then v_location->>'public_summary' when v_location->>'type' = 'online' then 'Online' else v_location->>'building' end,
            case when v_config->>'audience' = 'everyone' and v_location->>'type' <> 'online' then nullif(v_location->>'room', '') end)
          on conflict(id) do update set title = excluded.title, start_time = excluded.start_time, end_time = excluded.end_time, starts_at = excluded.starts_at, ends_at = excluded.ends_at, description = excluded.description, check_in = excluded.check_in, building = excluded.building, room = excluded.room;
          v_session_id := null;
          if (v_item->>'check_in')::boolean then
            v_session_id := (v_result->'check_in_session_ids'->>v_index)::uuid;
            v_index := v_index + 1;
            update public.check_in_sessions set agenda_item_id = (v_item->>'key')::uuid where id = v_session_id;
          end if;
          v_items := v_items || jsonb_build_array(v_item || jsonb_build_object('session_id', v_session_id));
        end loop;
        v_days := v_days || jsonb_build_array(v_day || jsonb_build_object('items', v_items));
      end loop;
      delete from public.event_agenda_items i using public.event_agenda_days d
      where i.event_agenda_day_id = d.id and d.event_id = v_event_id and not (i.id = any(v_item_ids));
      delete from public.event_agenda_days where event_id = v_event_id and not (id = any(v_day_ids));
      v_config := jsonb_set(v_config, '{dates}', v_days);
      insert into public.event_date_location_settings values(v_event_id, v_config, coalesce(v_existing.revision, 0) + 1)
      on conflict(event_id) do update set document = excluded.document, revision = excluded.revision;
      v_result := v_result || jsonb_build_object('date_location_revision', coalesce(v_existing.revision, 0) + 1);
    elsif v_config is not null and v_config <> 'null'::jsonb then
      for v_item in select value from jsonb_array_elements(v_config->'dates') loop
        v_days := v_days || jsonb_build_array(v_item || jsonb_build_object('session_id', v_result->'check_in_session_ids'->v_index));
        v_index := v_index + 1;
      end loop;
      v_config := jsonb_set(v_config, '{dates}', v_days);
      insert into public.event_date_location_settings(event_id, document, revision)
      values(v_event_id, v_config, coalesce(v_existing.revision, 0) + 1)
      on conflict(event_id) do update set document = excluded.document, revision = excluded.revision;
      v_result := v_result || jsonb_build_object('date_location_revision', coalesce(v_existing.revision, 0) + 1);
    end if;

    -- 5. Application timing, and the questions a published application
    -- event needs.
    v_timing := p_event->'_application_timing';
    if v_timing is not null then
      if jsonb_typeof(v_timing) <> 'object' then
        raise exception 'Invalid application timing settings.' using hint = 'EVENT_SETTINGS_CONFLICT';
      end if;
      insert into public.event_application_settings(event_id, decisions_release_at, confirmation_deadline)
      values(v_event_id, (v_timing->>'decisions_release_at')::timestamptz, (v_timing->>'confirmation_deadline')::timestamptz)
      on conflict(event_id) do update set decisions_release_at = excluded.decisions_release_at, confirmation_deadline = excluded.confirmation_deadline;
      -- Only when sent, so a page loaded before this existed can't clear them.
      if v_timing ? 'decision_messages' then
        update public.event_application_settings
        set decision_messages = v_timing->'decision_messages'
        where event_id = v_event_id;
      end if;
    end if;
    select * into v_saved from public.events where id = v_event_id;
    if v_saved.requires_application and (v_saved.status = 'active' or v_saved.publish_at is not null) then
      if not exists(select 1 from public.event_application_questions where event_id = v_event_id) or exists(
        select 1 from public.event_application_questions q where q.event_id = v_event_id and (
          nullif(btrim(q.question), '') is null
          or (q.response_type in ('short_text', 'long_text') and q.max_char_limit is not null and q.max_char_limit <= 0)
          or (q.response_type in ('checkbox', 'multiple_choice', 'dropdown') and (coalesce(cardinality(q.response_options), 0) = 0 or exists(select 1 from unnest(q.response_options) option where nullif(btrim(option), '') is null)))
        )
      ) then
        raise exception 'Applications require at least one valid question before publication.' using hint = 'APPLICATION_QUESTIONS_CONFLICT';
      end if;
    end if;
  exception when check_violation then
    if sqlerrm like '%application_timing_order%' then
      raise exception 'Confirm by must be later than Release decisions on.' using hint = 'EVENT_SETTINGS_CONFLICT';
    end if;
    raise;
  end;

  -- 6. People and resources (continued). All changes below participate in
  -- the caller's transaction; shared directory rows are never updated.
  if v_content is not null then
    delete from public.event_mentors where event_id = v_event_id;
    delete from public.event_sponsors where event_id = v_event_id;
    -- Retain section identities; park titles to allow renaming/swapping custom names.
    update public.event_people_sections set title = '__content_' || id::text where event_id = v_event_id;
    for v_section in select value from jsonb_array_elements(v_content->'sections') loop
      v_section_id := (v_section->>'key')::uuid;
      if exists(select 1 from public.event_people_sections where id = v_section_id and event_id <> v_event_id) then
        raise exception 'Section belongs to another event.' using hint = 'EVENT_CONTENT_INVALID';
      end if;
      insert into public.event_people_sections(id, event_id, title, sort_order) values(v_section_id, v_event_id, v_section->>'title', v_section_position)
      on conflict(id) do update set title = excluded.title, sort_order = excluded.sort_order;
      v_position := 0;
      for v_entry in select value from jsonb_array_elements(v_section->'items') loop
        v_entry_id := null;
        if v_section->>'kind' = 'Sponsors' then
          if v_entry->>'directory_id' is not null and not exists(select 1 from public.sponsors where id = (v_entry->>'key')::uuid and owner_event_id = v_event_id) then
            select * into v_sponsor from public.sponsors where id = (v_entry->>'directory_id')::uuid and owner_event_id is null;
            if not found then
              raise exception 'The selected shared sponsor was not found.' using hint = 'EVENT_CONTENT_INVALID';
            end if;
            if (v_sponsor.name, coalesce(v_sponsor.description, ''), coalesce(v_sponsor.website_url, ''), coalesce(v_sponsor.brand_logo_path, '')) is not distinct from
              (v_entry->>'name', v_entry->>'description', v_entry->>'url', v_entry->>'image_url') then
              v_entry_id := v_sponsor.id;
            end if;
          end if;
          if v_entry_id is null then
            v_entry_id := (v_entry->>'key')::uuid;
            if exists(select 1 from public.sponsors where id = v_entry_id and owner_event_id is distinct from v_event_id) then
              raise exception 'Entry belongs to another event.' using hint = 'EVENT_CONTENT_INVALID';
            end if;
            insert into public.sponsors(id, owner_event_id, name, description, website_url, brand_logo_path)
            values(v_entry_id, v_event_id, btrim(v_entry->>'name'), nullif(v_entry->>'description', ''), nullif(v_entry->>'url', ''), nullif(v_entry->>'image_url', ''))
            on conflict(id) do update set name = excluded.name, description = excluded.description, website_url = excluded.website_url, brand_logo_path = excluded.brand_logo_path;
          end if;
          insert into public.event_sponsors(event_id, sponsor_id, sort_order) values(v_event_id, v_entry_id, v_position);
        else
          if v_entry->>'directory_id' is not null and not exists(select 1 from public.mentors where id = (v_entry->>'key')::uuid and owner_event_id = v_event_id) then
            select * into v_mentor from public.mentors where id = (v_entry->>'directory_id')::uuid and owner_event_id is null;
            if not found then
              raise exception 'The selected shared person was not found.' using hint = 'EVENT_CONTENT_INVALID';
            end if;
            if (v_mentor.full_name, coalesce(v_mentor.position, ''), coalesce(v_mentor.description, ''), coalesce(v_mentor.linkedin_url, ''), coalesce(v_mentor.profile_image_path, '')) is not distinct from
              (v_entry->>'name', v_entry->>'position', v_entry->>'description', v_entry->>'url', v_entry->>'image_url') then
              v_entry_id := v_mentor.id;
            end if;
          end if;
          if v_entry_id is null then
            v_entry_id := (v_entry->>'key')::uuid;
            if exists(select 1 from public.mentors where id = v_entry_id and owner_event_id is distinct from v_event_id) then
              raise exception 'Entry belongs to another event.' using hint = 'EVENT_CONTENT_INVALID';
            end if;
            insert into public.mentors(id, owner_event_id, full_name, position, description, linkedin_url, profile_image_path)
            values(v_entry_id, v_event_id, btrim(v_entry->>'name'), nullif(v_entry->>'position', ''), nullif(v_entry->>'description', ''), nullif(v_entry->>'url', ''), nullif(v_entry->>'image_url', ''))
            on conflict(id) do update set full_name = excluded.full_name, position = excluded.position, description = excluded.description, linkedin_url = excluded.linkedin_url, profile_image_path = excluded.profile_image_path;
          end if;
          insert into public.event_mentors(event_id, section_id, mentor_id, sort_order) values(v_event_id, v_section_id, v_entry_id, v_position);
        end if;
        v_position := v_position + 1;
      end loop;
      v_section_position := v_section_position + 1;
    end loop;
    delete from public.event_people_sections
    where event_id = v_event_id and id not in (select (value->>'key')::uuid from jsonb_array_elements(v_content->'sections'));
    for v_link in select value from jsonb_array_elements(v_content->'links') loop
      if exists(select 1 from public.event_links where id = (v_link->>'id')::uuid and event_id <> v_event_id) then
        raise exception 'Resource belongs to another event.' using hint = 'EVENT_CONTENT_INVALID';
      end if;
    end loop;
    -- Links re-insert under their own ids; carry each one's agenda item over.
    select coalesce(jsonb_object_agg(id, agenda_item_id), '{}') into v_item_links
    from public.event_links where event_id = v_event_id and agenda_item_id is not null;
    delete from public.event_links where event_id = v_event_id;
    insert into public.event_links(id, event_id, type, label, url, visibility, sort_order, agenda_item_id)
    select (value->>'id')::uuid, v_event_id, (value->>'type')::public.event_link_type, nullif(btrim(value->>'label'), ''), value->>'url', (value->>'visibility')::public.event_link_visibility, ordinality - 1, (v_item_links->>(value->>'id'))::uuid
    from jsonb_array_elements(v_content->'links') with ordinality where value->>'type' <> 'volunteer_schedule';
    v_content := v_content || jsonb_build_object('revision', coalesce(v_content_revision, 0) + 1);
    insert into public.event_content_settings(event_id, document, revision) values(v_event_id, v_content, coalesce(v_content_revision, 0) + 1)
    on conflict(event_id) do update set document = excluded.document, revision = excluded.revision;
    v_result := v_result || jsonb_build_object('content', v_content);
  end if;

  return v_result;
end;
$function$;

-- 3. Sending ------------------------------------------------------------------

drop function public.claim_application_emails(integer, uuid[]);

create function public.claim_application_emails(
  p_limit integer default 25,
  p_event_ids uuid[] default null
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
    order by (due.kind = 'offer_reminder') desc, application.submitted_at nulls last, application.id
    limit greatest(least(coalesce(p_limit, 25), 100), 0)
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

revoke all on function public.claim_application_emails(integer, uuid[]) from public, anon, authenticated;
grant execute on function public.claim_application_emails(integer, uuid[]) to service_role;
