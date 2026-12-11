-- Once the first application is submitted, UX Hub execs may also tighten an
-- application question's limits. Like "required", a tightened limit binds
-- drafts and new submissions only: submitted applications are never
-- re-validated, and a draft over a new limit must be trimmed before it can be
-- submitted (submit_event_application already checks the character limit).
--
-- guard_locked_application_question keeps every other rule and drops the
-- limit, size and file-type checks. After the lock:
--
--   wording, description, order       free (wording stamps content_edited_at)
--   new question                      free, optional or required
--   is_required                       free
--   max_char_limit, max_file_size     free: lower, raise, set or clear
--   restrict_file_types, allowed_
--     file_types                      free: narrow, widen, start or stop
--   response_options                  append only
--   response_type                     never
--   delete                            never: retire it (retired_at) instead
--
-- Before the lock nothing changes. No column, signature or grant changes.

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
