-- Age gate and administrator-managed guardian consent for UNI-VERSE registrations.
alter table public.profiles
  add column if not exists date_of_birth date,
  add column if not exists guardian_email text,
  add column if not exists guardian_consent_status text not null default 'not_required',
  add column if not exists guardian_consent_requested_at timestamptz,
  add column if not exists guardian_consent_received_at timestamptz,
  add column if not exists minor_admin_notified_at timestamptz;

alter table public.profiles
  drop constraint if exists profiles_guardian_consent_status_check;
alter table public.profiles
  add constraint profiles_guardian_consent_status_check
  check (guardian_consent_status in ('not_required','awaiting_admin','requested','received'));


create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_full_name text;
  v_matric_number text;
  v_department_text text;
  v_department_id uuid;
  v_dob_text text;
  v_date_of_birth date;
  v_guardian_email text;
  v_is_minor boolean;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
begin
  v_full_name := nullif(btrim(new.raw_user_meta_data ->> 'full_name'), '');
  v_matric_number := nullif(upper(btrim(new.raw_user_meta_data ->> 'matric_number')), '');
  v_department_text := nullif(btrim(new.raw_user_meta_data ->> 'department_id'), '');
  if v_full_name is null or v_matric_number is null or v_department_text is null then return new; end if;
  if coalesce(new.raw_user_meta_data ->> 'verification_terms_accepted', 'false') <> 'true' then
    raise exception 'You must accept the UNI-VERSE Terms and Conditions before registering.';
  end if;
  v_dob_text := nullif(btrim(new.raw_user_meta_data ->> 'date_of_birth'), '');
  if v_dob_text is null then raise exception 'Date of birth is required before creating an account.'; end if;
  begin v_date_of_birth := v_dob_text::date;
  exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter a valid date of birth.'; end;
  if v_date_of_birth >= v_today then raise exception 'Date of birth must be in the past.'; end if;
  v_is_minor := v_today < (v_date_of_birth + interval '18 years')::date;
  v_guardian_email := nullif(lower(btrim(new.raw_user_meta_data ->> 'guardian_email')), '');
  if v_is_minor and (
    v_guardian_email is null
    or length(v_guardian_email) > 254
    or v_guardian_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or v_guardian_email = lower(new.email)
  ) then
    raise exception 'A valid parent or legal guardian email different from the student email is required for users under 18.';
  end if;
  begin v_department_id := v_department_text::uuid;
  exception when invalid_text_representation then raise exception 'Please select a valid active department.'; end;
  if not exists (select 1 from public.departments d where d.id = v_department_id and d.is_active = true) then
    raise exception 'Please select a valid active department.';
  end if;
  insert into public.profiles (
    id, full_name, matric_number, department_id, role, verification_terms_accepted,
    verification_terms_accepted_at, date_of_birth, guardian_email, guardian_consent_status
  ) values (
    new.id, v_full_name, v_matric_number, v_department_id, 'student', true, now(),
    v_date_of_birth, v_guardian_email, case when v_is_minor then 'awaiting_admin' else 'not_required' end
  );
  return new;
end;
$function$;

drop policy if exists "Admins update profiles for guardian consent" on public.profiles;
create policy "Admins update profiles for guardian consent"
on public.profiles for update to authenticated
using ((select private.is_admin()))
with check ((select private.is_admin()));


create or replace function private.guardian_consent_allows_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select p.role = 'admin' or p.guardian_consent_status in ('not_required','received')
    from public.profiles p
    where p.id = (select auth.uid())
  ), false);
$function$;

revoke all on function private.guardian_consent_allows_access() from public;
grant usage on schema private to authenticated;
grant execute on function private.guardian_consent_allows_access() to authenticated;

do $block$
declare
  table_name text;
  protected_tables text[] := array[
    'course_resources','course_videos','course_video_links',
    'quiz_question_bank','flashcard_question_bank',
    'quiz_attempts','quiz_sessions','note_summary_history','note_summary_usage',
    'student_timetable_events','student_push_subscriptions',
    'student_mobile_push_subscriptions','verification_requests'
  ];
begin
  foreach table_name in array protected_tables loop
    if to_regclass('public.' || table_name) is not null then
      execute format('drop policy if exists %I on public.%I', 'Require guardian consent for feature access', table_name);
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated using ((select private.guardian_consent_allows_access())) with check ((select private.guardian_consent_allows_access()))',
        'Require guardian consent for feature access', table_name
      );
    end if;
  end loop;
end;
$block$;

drop policy if exists "Require guardian consent for private storage" on storage.objects;
create policy "Require guardian consent for private storage"
on storage.objects as restrictive for all to authenticated
using (
  bucket_id not in ('student-verification','summary-pdfs','course-resources','course-videos')
  or (select private.guardian_consent_allows_access())
)
with check (
  bucket_id not in ('student-verification','summary-pdfs','course-resources','course-videos')
  or (select private.guardian_consent_allows_access())
);



create or replace function public.guard_profile_updates()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
    and not private.is_admin()
    and (
      new.id is distinct from old.id
      or new.matric_number is distinct from old.matric_number
      or new.department_id is distinct from old.department_id
      or new.role is distinct from old.role
      or new.verification_terms_accepted is distinct from old.verification_terms_accepted
      or new.verification_terms_accepted_at is distinct from old.verification_terms_accepted_at
      or new.is_verified is distinct from old.is_verified
      or new.verified_at is distinct from old.verified_at
      or new.verified_by is distinct from old.verified_by
      or new.date_of_birth is distinct from old.date_of_birth
      or new.guardian_email is distinct from old.guardian_email
      or new.guardian_consent_status is distinct from old.guardian_consent_status
      or new.guardian_consent_requested_at is distinct from old.guardian_consent_requested_at
      or new.guardian_consent_received_at is distinct from old.guardian_consent_received_at
      or new.minor_admin_notified_at is distinct from old.minor_admin_notified_at
      or new.created_at is distinct from old.created_at
    ) then
    raise exception 'You may only update your profile name. Protected account and consent fields cannot be changed.';
  end if;
  return new;
end;
$function$;
