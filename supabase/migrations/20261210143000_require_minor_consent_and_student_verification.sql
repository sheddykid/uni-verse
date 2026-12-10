-- Under-18 students receive feature access only after guardian consent and administrator verification.
create or replace function private.student_access_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select p.role = 'admin'
      or p.guardian_consent_status = 'not_required'
      or (p.guardian_consent_status = 'received' and p.is_verified = true)
    from public.profiles p
    where p.id = (select auth.uid())
  ), false);
$function$;

revoke all on function private.student_access_allowed() from public;
grant execute on function private.student_access_allowed() to authenticated;

-- ID submission is permitted after guardian consent, before student verification.
drop policy if exists "Require guardian consent for feature access" on public.verification_requests;
create policy "Require guardian consent for feature access"
on public.verification_requests as restrictive for all to authenticated
using ((select private.guardian_consent_allows_access()))
with check ((select private.guardian_consent_allows_access()));

do $block$
declare
  table_name text;
  protected_tables text[] := array[
    'course_resources','course_videos','course_video_links',
    'quiz_question_bank','flashcard_question_bank',
    'quiz_attempts','quiz_sessions','note_summary_history','note_summary_usage',
    'student_timetable_events','student_push_subscriptions',
    'student_mobile_push_subscriptions'
  ];
begin
  foreach table_name in array protected_tables loop
    if to_regclass('public.' || table_name) is not null then
      execute format('drop policy if exists %I on public.%I', 'Require guardian consent for feature access', table_name);
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated using ((select private.student_access_allowed())) with check ((select private.student_access_allowed()))',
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
  case
    when bucket_id = 'student-verification' then (select private.guardian_consent_allows_access())
    when bucket_id in ('summary-pdfs','course-resources','course-videos') then (select private.student_access_allowed())
    else true
  end
)
with check (
  case
    when bucket_id = 'student-verification' then (select private.guardian_consent_allows_access())
    when bucket_id in ('summary-pdfs','course-resources','course-videos') then (select private.student_access_allowed())
    else true
  end
);

create or replace function private.review_student_verification(
  p_request_id uuid,
  p_decision text,
  p_rejection_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.verification_requests%rowtype;
  v_admin uuid;
  v_consent_status text;
begin
  v_admin := auth.uid();
  if v_admin is null or not private.is_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved','rejected') then
    raise exception 'Decision must be approved or rejected.' using errcode = '22023';
  end if;
  select * into v_request
  from public.verification_requests
  where id = p_request_id and status = 'pending'
  for update;
  if not found then
    raise exception 'This verification request is no longer pending.' using errcode = 'P0002';
  end if;
  if p_decision = 'approved' then
    select guardian_consent_status into v_consent_status
    from public.profiles where id = v_request.user_id and role = 'student';
    if not found then raise exception 'Student profile could not be found.'; end if;
    if v_consent_status not in ('not_required','received') then
      raise exception 'Guardian consent must be recorded before this student can be verified.' using errcode = '42501';
    end if;
    update public.profiles
      set is_verified = true, verified_at = now(), verified_by = v_admin, updated_at = now()
    where id = v_request.user_id and role = 'student';
    update public.verification_requests
      set status = 'approved', rejection_reason = null, reviewed_at = now(), reviewed_by = v_admin
    where id = p_request_id;
  else
    update public.verification_requests
      set status = 'rejected',
          rejection_reason = nullif(left(btrim(coalesce(p_rejection_reason,'')),1000),''),
          reviewed_at = now(), reviewed_by = v_admin
    where id = p_request_id;
  end if;
  return jsonb_build_object('success', true, 'decision', p_decision, 'user_id', v_request.user_id);
end;
$function$;
