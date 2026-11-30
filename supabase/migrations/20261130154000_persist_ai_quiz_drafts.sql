-- Preserve generated quiz drafts with their assistant conversation message.
-- This lets a learner resume review and timer setup after refreshing or reopening.
ALTER TABLE public.ai_chat_messages ADD COLUMN IF NOT EXISTS quiz_draft jsonb CHECK (quiz_draft IS NULL OR jsonb_typeof(quiz_draft) = 'object');
