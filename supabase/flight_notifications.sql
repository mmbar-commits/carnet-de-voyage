-- Flight notification deduplication & live status tracking table
-- Run once in Supabase SQL Editor.

create table if not exists public.flight_notification_state (
  family_code text not null,
  flight_id text not null,
  sent_keys text[] not null default '{}',
  last_checked_at timestamptz,
  last_status text,
  last_delay_min integer,
  last_gate text,
  last_terminal text,
  updated_at timestamptz not null default now(),
  primary key (family_code, flight_id)
);

-- Service-role only (Edge Functions); lock down direct client access via RLS
alter table public.flight_notification_state enable row level security;
