-- Claude connector keys. A key lets the owner's Claude chats read and write the owner's own
-- Forma data through the claude-mcp Edge Function. Only the SHA-256 of a key is stored; the key
-- itself is shown once in the app. Keys can be revoked at any time.
create table public.connector_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  label text not null default 'Claude' check (char_length(label) between 1 and 60),
  timezone text not null default 'UTC' check (char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index connector_tokens_user_idx on public.connector_tokens (user_id);

alter table public.connector_tokens enable row level security;

create policy "connector_tokens: select own" on public.connector_tokens
  for select to authenticated using (user_id = (select auth.uid()));
create policy "connector_tokens: insert own" on public.connector_tokens
  for insert to authenticated with check (user_id = (select auth.uid()));
-- Only revoking (or relabelling) is allowed: the hash and owner can never change.
create policy "connector_tokens: update own" on public.connector_tokens
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "connector_tokens: delete own" on public.connector_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.connector_tokens from anon;
grant select, insert, delete on public.connector_tokens to authenticated;
grant update (label, revoked_at) on public.connector_tokens to authenticated;

-- At most 5 active keys per user.
create or replace function public.connector_tokens_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.connector_tokens where user_id = new.user_id and revoked_at is null) >= 5 then
    raise exception 'too many active connector keys' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger connector_tokens_limit before insert on public.connector_tokens
for each row execute function public.connector_tokens_limit();
