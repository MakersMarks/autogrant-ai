-- Owner analytics for AutoGrant.
--
-- Run this in Lovable (Database). It is not a migration file and must not be
-- added to supabase/migrations. The app reads and writes this table only
-- through server functions; no browser role gets a policy.

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  session_id text not null check (char_length(session_id) between 8 and 64),
  user_id uuid,
  event_type text not null check (event_type in ('pageview', 'funnel_step', 'grant_interaction', 'draft_action')),
  event_name text not null check (char_length(event_name) between 1 and 80),
  path text not null check (char_length(path) between 1 and 300),
  referrer text check (char_length(referrer) <= 500),
  utm_source text check (char_length(utm_source) <= 120),
  utm_medium text check (char_length(utm_medium) <= 120),
  utm_campaign text check (char_length(utm_campaign) <= 160),
  utm_term text check (char_length(utm_term) <= 160),
  utm_content text check (char_length(utm_content) <= 160),
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

grant all on public.analytics_events to service_role;
revoke all on public.analytics_events from public, anon, authenticated;

create index if not exists analytics_events_created_at_idx
  on public.analytics_events (created_at desc);
create index if not exists analytics_events_event_name_idx
  on public.analytics_events (event_name);
create index if not exists analytics_events_session_id_idx
  on public.analytics_events (session_id);
create index if not exists analytics_events_user_id_idx
  on public.analytics_events (user_id);

-- Only the server's service role can read or write.
-- The owner-only check lives in loadAnalytics.
alter table public.analytics_events enable row level security;
create policy "Server manages analytics events"
  on public.analytics_events for all to service_role
  using (true) with check (true);
