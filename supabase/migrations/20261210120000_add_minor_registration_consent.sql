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
  if v_date_of_birth >= current_date then raise exception 'Date of birth must be in the past.'; end if;
  v_is_minor := current_date < (v_date_of_birth + interval '18 years')::date;
  v_guardian_email := nullif(lower(btrim(new.raw_user_meta_data ->> 'guardian_email')), '');
  if v_is_minor and (v_guardian_email is null or length(v_guardian_email) > 254 or v_guardian_email !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$') then
    raise exception 'A valid parent or legal guardian email is required for users under 18.';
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
