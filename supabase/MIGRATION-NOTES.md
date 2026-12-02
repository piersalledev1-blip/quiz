# Migration history notes

Production project: `pmltlbgaazgfkhgxsaxu` (org "Piersalle DEV").
Reconciled on 2026-12-02. `supabase db push --linked --dry-run` now reports
"Remote database is up to date."

## Drift that existed

Nineteen migrations had been applied through the dashboard SQL editor while only
sixteen files existed in `supabase/migrations/`. `supabase db push` compares by
version, so it would have re-run eight migrations whose objects already existed,
and it refused to run at all while remote-only versions were present.

### Applied under a different version timestamp

The repo had the same migration under its own timestamp. Each file was renamed to
the version production recorded, so local and remote history are now identical:

| Old repo version | Production version (current filename) |
| --- | --- |
| 20261128233310 | 20261128233337 |
| 20261129060000 | 20261129060053 |
| 20261129070000 | 20261129060408 |
| 20261129080000 | 20261129070540 |
| 20261129094200 | 20261129095709 |
| 20261130114500 | 20261130114157 |
| 20261130153500 | 20261130153812 |
| 20261130154000 | 20261130153839 |

### Applied with no file in the repo

Reconstructed from the live schema, marked as retrofits in their file headers:

- `20261129000035_optional_contact_email` — `profiles.contact_email` plus the
  case-insensitive partial unique index
- `20261129054939_add_quiz_progress_revision` — `user_quizzes.progress_revision`
- `20261130115016_ai_chat_live_progress_jobs` — `public.ai_chat_jobs`

## Edge Function source check

The deployed `quiz` (v61) and `account` (v19) functions were downloaded and
compared against the repo. The downloaded files are transpiled bundles (types
stripped, reformatted), so a textual diff is meaningless; comparing their string
literals showed the same set of messages and SQL on both sides. The high version
numbers come from repeated deploys, not from unreviewed dashboard edits.

Do not commit a downloaded function: `supabase functions download` overwrites the
TypeScript source with the bundle. Use it only for comparison, then restore it
with `git checkout -- supabase/functions/<slug>/index.ts`.

## Rule going forward

Write the migration, then apply it with `supabase db push`. Do not apply schema
changes through the dashboard SQL editor — that is what caused this drift.
