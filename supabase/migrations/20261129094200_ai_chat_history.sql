-- Assessment Studio: persistent per-user AI assistant conversations.
create table public.ai_chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(trim(content)) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index ai_chat_messages_user_conversation_idx on public.ai_chat_messages(user_id, conversation_id, created_at asc);
create index ai_chat_messages_user_recent_idx on public.ai_chat_messages(user_id, created_at desc);
alter table public.ai_chat_messages enable row level security;
create policy "Users can view their own AI messages" on public.ai_chat_messages
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own AI messages" on public.ai_chat_messages
  for insert to authenticated with check ((select auth.uid()) = user_id);
grant select, insert on public.ai_chat_messages to authenticated;
revoke all on public.ai_chat_messages from anon;
