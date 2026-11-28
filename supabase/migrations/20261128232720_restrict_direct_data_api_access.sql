-- All browser-facing quiz access is routed through authenticated Edge Functions.
-- The service role is never exposed to the browser; public roles get no direct table writes.
revoke all on public.profiles from anon, authenticated;
revoke all on public.quizzes from anon, authenticated;
revoke all on public.user_quizzes from anon, authenticated;
revoke all on public.quiz_attempts from anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
