ALTER POLICY "Owners manage draft jobs" ON public.draft_jobs
  USING (
    (SELECT auth.uid()) = user_id
    AND COALESCE((SELECT auth.jwt())->>'is_anonymous', 'false') = 'false'
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND COALESCE((SELECT auth.jwt())->>'is_anonymous', 'false') = 'false'
  );
ALTER POLICY "Owners manage draft sections" ON public.draft_sections
  USING (
    COALESCE((SELECT auth.jwt())->>'is_anonymous', 'false') = 'false'
    AND EXISTS (
      SELECT 1 FROM public.draft_jobs AS job
      WHERE job.id = draft_sections.job_id AND job.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    COALESCE((SELECT auth.jwt())->>'is_anonymous', 'false') = 'false'
    AND EXISTS (
      SELECT 1 FROM public.draft_jobs AS job
      WHERE job.id = draft_sections.job_id AND job.user_id = (SELECT auth.uid())
    )
  );