-- Application questions stay editable after the first application is submitted,
-- within rules that never make a submitted application invalid:
--
--   wording, description, order       free (wording stamps content_edited_at)
--   new question                      free, optional or required
--   is_required                       free (a new "required" binds drafts and
--                                     new submissions only; submitted
--                                     applications are never re-validated)
--   max_char_limit, max_file_size     raise or clear only
--   allowed_file_types                widen only, or stop restricting
--   response_options                  append only
--   response_type                     never
--   delete                            never: retire it (retired_at) instead
--
-- Before the lock nothing changes, deletes included. Both columns are
-- nullable and every function keeps its signature and grants, so the code in
-- production keeps working: it never sends retired_at, which a save then leaves
-- as it is.
alter table public.event_application_questions
  add column retired_at timestamptz,
  add column content_edited_at timestamptz;

create or replace function public.guard_locked_application_question()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_event uuid;
  v_locked boolean;
begin
  v_event := case when tg_op = 'DELETE' then old.event_id else new.event_id end;
  perform 1 from public.events where id = v_event for update;
  if tg_op = 'UPDATE' and old.event_id <> new.event_id then
    raise exception 'An application question cannot change events.' using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  -- The parent event is going away: its questions cascade with it.
  if not exists(select 1 from public.events where id = v_event) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  v_locked := exists(
    select 1 from public.event_application_settings
    where event_id = v_event and questions_locked_at is not null
  );

  if not v_locked then
    if tg_op = 'DELETE' then return old; end if;
    -- Only an edit after the lock stamps content_edited_at, and only here.
    new.content_edited_at := case when tg_op = 'UPDATE' then old.content_edited_at end;
    return new;
  end if;

  if tg_op = 'DELETE' then
    raise exception 'Application questions can''t be deleted after the first application is submitted, because that would delete its answers. Retire "%" instead.', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  if tg_op = 'INSERT' then
    new.content_edited_at := null;
    return new;
  end if;

  if new.response_type is distinct from old.response_type then
    raise exception 'The response type of "%" can''t change after applications open, because answers are stored in its type. Add a new question and retire this one instead.', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  if new.max_char_limit is not null and (old.max_char_limit is null or new.max_char_limit < old.max_char_limit) then
    raise exception 'Existing answers would no longer fit: you can only raise the character limit of "%".', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  if new.max_file_size_bytes is not null and (old.max_file_size_bytes is null or new.max_file_size_bytes < old.max_file_size_bytes) then
    raise exception 'Existing files would no longer fit: you can only raise the file size limit of "%".', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  if new.restrict_file_types and not old.restrict_file_types then
    raise exception 'Existing files might not be accepted: "%" can''t start restricting file types after applications open.', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;
  if new.restrict_file_types and old.restrict_file_types and not (
    array(select lower(type) from unnest(coalesce(old.allowed_file_types, '{}')) type)
    <@ array(select lower(type) from unnest(coalesce(new.allowed_file_types, '{}')) type)
  ) then
    raise exception 'Existing files might not be accepted: you can only add file types to "%", not remove them.', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  if cardinality(old.response_options) > 0 and (
    cardinality(new.response_options) is null
    or cardinality(new.response_options) < cardinality(old.response_options)
    or new.response_options[1:cardinality(old.response_options)] is distinct from old.response_options
  ) then
    raise exception 'Existing answers would no longer match: you can only add options to "%", not remove, rename or reorder the ones applicants chose from.', old.question
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  new.content_edited_at := case
    when new.question is distinct from old.question or new.description is distinct from old.description
      then now()
    else old.content_edited_at
  end;
  return new;
end $$;
revoke all on function public.guard_locked_application_question() from public, anon, authenticated;

create or replace function public.save_event_application_questions(
  p_event_id uuid,
  p_questions jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_items jsonb;
  v_item record;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_conflict text;
  v_removed_files text[];
  v_locked boolean;
begin
  if jsonb_typeof(coalesce(p_questions, '[]'::jsonb)) <> 'array' then
    raise exception 'Application questions must be an array.';
  end if;

  -- Serialize edits with first submission, including applications inserted
  -- concurrently (locking existing application rows cannot cover that case).
  perform 1 from public.events where id = p_event_id for update;

  -- Every item with its id: its own when it has the key, otherwise
  -- (the production builder) the question at the same position with the same
  -- text and type, or null.
  with existing as (
    select
      question.id,
      question.question,
      question.response_type::text as response_type,
      row_number() over (
        order by question.sort_order, question.created_at, question.id
      ) as position
    from public.event_application_questions question
    where question.event_id = p_event_id
  )
  select coalesce(
    jsonb_agg(
      item.value || jsonb_build_object(
        'id',
        case when item.value ? 'id' then item.value -> 'id' else to_jsonb(legacy.id) end
      )
      order by item.position
    ),
    '[]'::jsonb
  )
  into v_items
  from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb))
    with ordinality as item(value, position)
  left join existing legacy
    on not (item.value ? 'id')
   and legacy.position = item.position
   and legacy.question = item.value ->> 'question'
   and legacy.response_type = item.value ->> 'response_type';

  if exists (
    select 1
    from jsonb_array_elements(v_items) as item(value)
    where item.value ->> 'id' is not null
    group by (item.value ->> 'id')::uuid
    having count(*) > 1
  ) then
    raise exception 'The same application question was sent more than once.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(v_items) as item(value)
    where item.value ->> 'id' is not null
      and not exists (
        select 1
        from public.event_application_questions question
        where question.id = (item.value ->> 'id')::uuid
          and question.event_id = p_event_id
      )
  ) then
    raise exception 'An application question was changed somewhere else since this page loaded. Reload the page and apply your changes again.'
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  -- After the first submitted application the questions are not frozen, but
  -- every change is checked by guard_locked_application_question against what
  -- applicants already answered: this function writes, and the trigger decides.
  v_locked := exists(
    select 1 from public.event_application_settings
    where event_id = p_event_id and questions_locked_at is not null
  );

  -- An answer is stored as text in its type's encoding (a checkbox's is a
  -- JSON array, a file's a storage key), so a new type would misread it.
  select question.question
  into v_conflict
  from jsonb_array_elements(v_items) with ordinality as item(value, position)
  join public.event_application_questions question
    on question.id = (item.value ->> 'id')::uuid
  where question.response_type::text is distinct from item.value ->> 'response_type'
    and exists (
      select 1
      from public.event_application_responses response
      where response.event_application_question_id = question.id
        and nullif(btrim(response.response), '') is not null
        and not (question.response_type = 'checkbox' and response.response ~ '^\s*\[\s*\]\s*$')
    )
  order by item.position
  limit 1;

  if found then
    raise exception '"%" already has answers, so its response type cannot change. Add a new question instead.', v_conflict
      using hint = 'APPLICATION_QUESTIONS_CONFLICT';
  end if;

  -- What remains are draft answers. Their files would be orphaned, so the
  -- caller removes them.
  select coalesce(array_agg(response.response order by response.response), '{}')
  into v_removed_files
  from public.event_application_responses response
  join public.event_application_questions question
    on question.id = response.event_application_question_id
  where question.event_id = p_event_id
    and question.response_type = 'file_upload'
    and nullif(btrim(response.response), '') is not null
    and not exists (
      select 1
      from jsonb_array_elements(v_items) as item(value)
      where (item.value ->> 'id')::uuid = question.id
    );

  delete from public.event_application_questions question
  where question.event_id = p_event_id
    and not exists (
      select 1
      from jsonb_array_elements(v_items) as item(value)
      where (item.value ->> 'id')::uuid = question.id
    );

  for v_item in
    select
      item.position,
      question.id,
      question.question,
      question.description,
      question.response_type,
      coalesce(question.is_required, false) as is_required,
      coalesce(question.sort_order, (item.position - 1)::integer) as sort_order,
      question.max_char_limit,
      question.response_options,
      question.response_type = 'file_upload' as is_file,
      item.value as raw,
      -- Whether the payload says anything about retiring: an absent key (an
      -- older client) leaves it as is, null un-retires, a value retires now.
      case
        when not (item.value ? 'retired_at') then 'keep'
        when nullif(item.value ->> 'retired_at', '') is null then 'clear'
        else 'set'
      end as retire_op
    from jsonb_array_elements(v_items) with ordinality as item(value, position)
    cross join lateral pg_catalog.jsonb_populate_record(
      null::public.event_application_questions,
      item.value
    ) as question
    order by item.position
  loop
    if v_item.id is null then
      insert into public.event_application_questions (
        event_id,
        question,
        description,
        response_type,
        is_required,
        sort_order,
        max_char_limit,
        response_options,
        restrict_file_types,
        allowed_file_types,
        max_file_size_bytes,
        retired_at
      )
      values (
        p_event_id,
        v_item.question,
        v_item.description,
        v_item.response_type,
        v_item.is_required,
        v_item.sort_order,
        v_item.max_char_limit,
        v_item.response_options,
        v_item.is_file,
        case when v_item.is_file then array['pdf'] end,
        case when v_item.is_file then 5242880 end,
        case when v_item.retire_op = 'set' then now() end
      )
      returning id into v_id;
    else
      -- Only a changed row is written, so updated_at means something. Before
      -- the lock a file question is always one PDF of at most 5 MB. After it,
      -- the file settings are the payload's when it names them, else the stored
      -- ones; the trigger refuses a narrowing.
      update public.event_application_questions existing
      set question = next.question,
          description = next.description,
          response_type = next.response_type,
          is_required = next.is_required,
          sort_order = next.sort_order,
          max_char_limit = next.max_char_limit,
          response_options = next.response_options,
          restrict_file_types = next.restrict_file_types,
          allowed_file_types = next.allowed_file_types,
          max_file_size_bytes = next.max_file_size_bytes,
          retired_at = next.retired_at
      from (
        select
          stored.id,
          v_item.question as question,
          v_item.description as description,
          v_item.response_type as response_type,
          v_item.is_required as is_required,
          v_item.sort_order as sort_order,
          v_item.max_char_limit as max_char_limit,
          v_item.response_options as response_options,
          case
            when v_locked then coalesce((v_item.raw ->> 'restrict_file_types')::boolean, stored.restrict_file_types)
            else v_item.is_file
          end as restrict_file_types,
          case
            when v_locked and v_item.raw ? 'allowed_file_types' then
              case when jsonb_typeof(v_item.raw -> 'allowed_file_types') = 'array'
                then array(select jsonb_array_elements_text(v_item.raw -> 'allowed_file_types')) end
            when v_locked then stored.allowed_file_types
            else case when v_item.is_file then array['pdf'] end
          end as allowed_file_types,
          case
            when v_locked and v_item.raw ? 'max_file_size_bytes' then (v_item.raw ->> 'max_file_size_bytes')::bigint
            when v_locked then stored.max_file_size_bytes
            else case when v_item.is_file then 5242880::bigint end
          end as max_file_size_bytes,
          case v_item.retire_op
            when 'clear' then null
            when 'set' then coalesce(stored.retired_at, now())
            else stored.retired_at
          end as retired_at
        from public.event_application_questions stored
        where stored.id = v_item.id
      ) next
      where existing.id = next.id
        and (
          existing.question,
          existing.description,
          existing.response_type,
          existing.is_required,
          existing.sort_order,
          existing.max_char_limit,
          existing.response_options,
          existing.restrict_file_types,
          existing.allowed_file_types,
          existing.max_file_size_bytes,
          existing.retired_at
        ) is distinct from (
          next.question,
          next.description,
          next.response_type,
          next.is_required,
          next.sort_order,
          next.max_char_limit,
          next.response_options,
          next.restrict_file_types,
          next.allowed_file_types,
          next.max_file_size_bytes,
          next.retired_at
        );
      v_id := v_item.id;
    end if;

    v_ids := v_ids || v_id;
  end loop;

  return jsonb_build_object(
    'question_ids', to_jsonb(v_ids),
    'removed_files', to_jsonb(v_removed_files)
  );
end;
$$;

revoke all on function public.save_event_application_questions(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_event_application_questions(uuid, jsonb)
  to service_role;

-- Retired questions are skipped by the required-answer check; nothing else changes.
create or replace function public.submit_event_application(p_application_id uuid)
returns table (status text, missing_question_ids uuid[])
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_application public.event_applications%rowtype;
  v_event       public.events%rowtype;
  v_missing     uuid[];
begin
  -- Acquire the editor's event lock before reading questions or locking the
  -- application. Validate against the question set that this submission locks.
  perform 1 from public.events where id = (
    select event_id from public.event_applications
    where id = p_application_id and user_id = public.current_user_info_id()
  ) for update;
  select * into v_application
  from public.event_applications application
  where application.id = p_application_id
    and application.user_id = public.current_user_info_id()
  for update;

  if not found then
    return query select 'NOT_FOUND'::text, '{}'::uuid[];
    return;
  end if;

  if v_application.status <> 'draft' then
    return query select 'NOT_DRAFT'::text, '{}'::uuid[];
    return;
  end if;

  select * into v_event
  from public.events event
  where event.id = v_application.event_id;

  -- A canceled event takes no more applications (this migration's one change).
  if not v_event.requires_application
     or v_event.canceled_at is not null
     or not (public.event_is_public(v_event.status, v_event.publish_at) or public.is_admin()) then
    return query select 'NOT_ACCEPTING_APPLICATIONS'::text, '{}'::uuid[];
    return;
  end if;

  if v_event.registration_opens_at is not null and now() < v_event.registration_opens_at then
    return query select 'REGISTRATION_NOT_OPEN'::text, '{}'::uuid[];
    return;
  end if;

  if v_event.registration_closes_at is not null and now() > v_event.registration_closes_at then
    return query select 'REGISTRATION_CLOSED'::text, '{}'::uuid[];
    return;
  end if;

  select coalesce(array_agg(question.id order by question.sort_order, question.created_at, question.id), '{}')
  into v_missing
  from public.event_application_questions question
  left join public.event_application_responses response
    on response.event_application_question_id = question.id
   and response.application_id = v_application.id
  cross join lateral (
    select nullif(btrim(coalesce(response.response, '')), '') as answer
  ) answer
  where question.event_id = v_event.id
    -- A retired question is no longer asked, so it can't be missing.
    and question.retired_at is null
    and (
      -- Missing: nothing, whitespace, or an empty checkbox selection.
      (
        question.is_required
        and (
          answer.answer is null
          or (question.response_type = 'checkbox' and answer.answer ~ '^\[\s*\]$')
        )
      )
      -- Too long.
      or (
        answer.answer is not null
        and question.max_char_limit is not null
        and question.response_type in ('short_text', 'long_text')
        and char_length(response.response) > question.max_char_limit
      )
      -- A file answer must be an object this applicant uploaded for it.
      or (
        answer.answer is not null
        and question.response_type = 'file_upload'
        and not exists (
          select 1
          from storage.objects object
          where object.bucket_id = 'application-files'
            and object.name = response.response
            and starts_with(
              object.name,
              v_application.user_id::text || '/' || v_application.id::text || '/'
                || question.id::text || '/'
            )
        )
      )
    );

  if cardinality(v_missing) > 0 then
    return query select 'INCOMPLETE'::text, v_missing;
    return;
  end if;

  perform set_config('uxhub.submitting_application', 'on', true);
  update public.event_applications application
  set status = 'submitted', submitted_at = now()
  where application.id = v_application.id;
  perform set_config('uxhub.submitting_application', 'off', true);

  return query select 'SUBMITTED'::text, '{}'::uuid[];
end;
$$;

revoke all on function public.submit_event_application(uuid) from public, anon;
grant execute on function public.submit_event_application(uuid) to authenticated, service_role;
