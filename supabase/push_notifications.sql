-- ============================================================================
-- Carnet de Voyage — Table des abonnements Web Push (notifications mobiles)
-- Idempotent : peut être exécuté plusieurs fois sans risque.
-- ============================================================================

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_email_idx
  on public.push_subscriptions (lower(email));

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

grant select, insert, update, delete on public.push_subscriptions to authenticated;

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users read own push_subscriptions" on public.push_subscriptions;
create policy "Users read own push_subscriptions"
  on public.push_subscriptions
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users insert own push_subscriptions" on public.push_subscriptions;
create policy "Users insert own push_subscriptions"
  on public.push_subscriptions
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users update own push_subscriptions" on public.push_subscriptions;
create policy "Users update own push_subscriptions"
  on public.push_subscriptions
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users delete own push_subscriptions" on public.push_subscriptions;
create policy "Users delete own push_subscriptions"
  on public.push_subscriptions
  for delete
  to authenticated
  using (user_id = auth.uid());

notify pgrst, 'reload schema';
