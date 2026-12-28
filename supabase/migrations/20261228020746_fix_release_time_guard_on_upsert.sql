-- Let an upcoming "Release decisions on" move once applications are decided.
--
-- The builder saves application timing with `insert ... on conflict do update`,
-- and Postgres runs the BEFORE INSERT trigger on that statement even when the
-- row exists. guard_application_release_time (20261117060726) then took the
-- saved release for "none set", so with any decided application it refused
-- every save that carried a future release, changed or not.
--
-- An insert now compares against the event's saved release, if it has one.
-- What the guard refuses is otherwise unchanged.
create or replace function public.guard_application_release_time()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old timestamptz;
begin
  if tg_op = 'UPDATE' then
    v_old := old.decisions_release_at;
  else
    select settings.decisions_release_at into v_old
    from public.event_application_settings settings
    where settings.event_id = new.event_id;
  end if;

  if new.decisions_release_at is not null
     and new.decisions_release_at > now()
     and new.decisions_release_at is distinct from v_old
     and (
       (v_old is not null and v_old <= now())
       or (v_old is null and exists (
         select 1 from public.event_applications a
         where a.event_id = new.event_id
           and a.status in ('accepted', 'waitlisted', 'rejected')
       ))
     ) then
    raise exception 'Applicants can already see decisions, so Release decisions on can’t move later than now.'
      using hint = 'EVENT_SETTINGS_CONFLICT';
  end if;
  return new;
end;
$$;
