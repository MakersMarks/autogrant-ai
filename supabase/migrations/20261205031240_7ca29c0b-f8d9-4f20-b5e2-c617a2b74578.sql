CREATE TABLE public.draft_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  program jsonb NOT NULL,
  manifest jsonb,
  status text DEFAULT 'queued',
  attempts jsonb DEFAULT '[]'::jsonb,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.draft_jobs TO authenticated;
GRANT ALL ON public.draft_jobs TO service_role;
ALTER TABLE public.draft_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage draft jobs" ON public.draft_jobs
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TABLE public.draft_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.draft_jobs(id) ON DELETE CASCADE,
  idx int,
  heading text,
  prompt text,
  content text,
  status text DEFAULT 'pending',
  lease_owner text,
  lease_expires_at timestamptz,
  model text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, idx)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.draft_sections TO authenticated;
GRANT ALL ON public.draft_sections TO service_role;
ALTER TABLE public.draft_sections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage draft sections" ON public.draft_sections
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.draft_jobs AS job
    WHERE job.id = draft_sections.job_id AND job.user_id = (SELECT auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.draft_jobs AS job
    WHERE job.id = draft_sections.job_id AND job.user_id = (SELECT auth.uid())
  ));

CREATE INDEX draft_jobs_user_id_idx ON public.draft_jobs(user_id);

CREATE FUNCTION public.touch_draft_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.touch_draft_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_draft_updated_at() TO authenticated, service_role;
CREATE TRIGGER draft_jobs_updated_at
  BEFORE UPDATE ON public.draft_jobs
  FOR EACH ROW EXECUTE FUNCTION public.touch_draft_updated_at();
CREATE TRIGGER draft_sections_updated_at
  BEFORE UPDATE ON public.draft_sections
  FOR EACH ROW EXECUTE FUNCTION public.touch_draft_updated_at();