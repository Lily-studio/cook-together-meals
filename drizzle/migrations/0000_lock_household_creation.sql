DROP POLICY IF EXISTS "households_insert" ON public.households;
REVOKE INSERT ON public.households FROM anon, authenticated;