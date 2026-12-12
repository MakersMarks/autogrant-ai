-- Document facts: columns the app fills from an uploaded document.
--
-- Applied to Supabase project amcuaoihfwtffvyjrbuu (autogrant-ai) on 2026-12-12
-- through the Supabase Management API. The seven columns are live, PostgREST
-- reloaded its schema, and src/integrations/supabase/types.ts was regenerated
-- from the live schema. Keep this file as the record of the change. Running it
-- again is safe: every ADD COLUMN uses IF NOT EXISTS.
--
-- The app writes each column only when it is empty, so an answer the applicant
-- already gave is never replaced. An upload also fills employee_count,
-- months_in_business and annual_revenue, which already existed on profiles.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS legal_name text,
  ADD COLUMN IF NOT EXISTS ein text,
  ADD COLUMN IF NOT EXISTS uei text,
  ADD COLUMN IF NOT EXISTS formation_date date,
  ADD COLUMN IF NOT EXISTS state_of_formation text,
  ADD COLUMN IF NOT EXISTS business_address text,
  ADD COLUMN IF NOT EXISTS naics_code text;

COMMENT ON COLUMN public.profiles.legal_name IS 'Exact legal name as printed on a formation or IRS document.';
COMMENT ON COLUMN public.profiles.ein IS 'Employer Identification Number, formatted 12-3456789.';
COMMENT ON COLUMN public.profiles.uei IS 'SAM.gov Unique Entity ID, 12 characters.';
COMMENT ON COLUMN public.profiles.formation_date IS 'Date the entity was formed, as printed on the document.';
COMMENT ON COLUMN public.profiles.state_of_formation IS 'Two-letter code of the state or jurisdiction of formation.';
COMMENT ON COLUMN public.profiles.business_address IS 'Principal place of business as printed on the document.';
COMMENT ON COLUMN public.profiles.naics_code IS 'Six-digit NAICS code printed on the document.';

-- Existing row-level policies already cover these columns: the owner reads and
-- updates their own profile, and no other role can read it.
