-- AI conversations contain private prompts and uploaded study documents.
-- All reads and writes must pass through the authenticated Edge Function.
-- The service role remains able to access this table server-side.
REVOKE ALL PRIVILEGES ON TABLE public.ai_chat_messages FROM PUBLIC, anon, authenticated;
