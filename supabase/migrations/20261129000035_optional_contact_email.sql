-- Retrofit: this migration was applied to project pmltlbgaazgfkhgxsaxu directly
-- (version 20261129000035_optional_contact_email) before the SQL was committed.
-- Reconstructed from the live schema on 2026-12-02 so local history matches
-- production. Safe to re-run; every statement is idempotent.

alter table public.profiles
  add column if not exists contact_email text;

-- Case-insensitive uniqueness, ignoring rows with no contact email.
create unique index if not exists profiles_contact_email_unique
  on public.profiles (lower(contact_email))
  where contact_email is not null;
