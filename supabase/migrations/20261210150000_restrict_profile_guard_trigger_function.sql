-- Trigger-only profile guard must not be callable through the public Data API.
revoke all on function public.guard_profile_updates() from public, anon, authenticated;
