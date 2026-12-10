CREATE TABLE public.analytics_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 session_id text NOT NULL CHECK (char_length(session_id) BETWEEN 8 AND 64),
 user_id uuid,
 event_type text NOT NULL CHECK (event_type IN ('pageview','funnel_step','grant_interaction','draft_action')),
 event_name text NOT NULL CHECK (char_length(event_name) BETWEEN 1 AND 80),
 path text NOT NULL CHECK (char_length(path) BETWEEN 1 AND 300),
 referrer text CHECK (char_length(referrer) <= 500),
 utm_source text CHECK (char_length(utm_source) <= 120),
 utm_medium text CHECK (char_length(utm_medium) <= 120),
 utm_campaign text CHECK (char_length(utm_campaign) <= 160),
 utm_term text CHECK (char_length(utm_term) <= 160),
 utm_content text CHECK (char_length(utm_content) <= 160),
 properties jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.analytics_events TO service_role;
REVOKE ALL ON public.analytics_events FROM PUBLIC, anon, authenticated;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX analytics_events_created_at_idx ON public.analytics_events (created_at DESC);
CREATE INDEX analytics_events_event_name_idx ON public.analytics_events (event_name);
CREATE INDEX analytics_events_session_id_idx ON public.analytics_events (session_id);
CREATE INDEX analytics_events_user_id_idx ON public.analytics_events (user_id);
DROP POLICY IF EXISTS "prices updatable by signed-in users" ON public.product_prices;
DROP POLICY IF EXISTS "prices writable by signed-in users" ON public.product_prices;
REVOKE INSERT, UPDATE, DELETE ON public.product_prices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.product_prices TO authenticated;
GRANT ALL ON public.product_prices TO service_role;
ALTER TABLE public.product_prices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "search log readable by signed-in users" ON public.price_searches;
DROP POLICY IF EXISTS "search log writable by signed-in users" ON public.price_searches;
REVOKE ALL ON public.price_searches FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.price_searches TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.price_searches_id_seq TO service_role;
ALTER TABLE public.price_searches ENABLE ROW LEVEL SECURITY;