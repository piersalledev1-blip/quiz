alter table public.ai_chat_messages
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_text text;
