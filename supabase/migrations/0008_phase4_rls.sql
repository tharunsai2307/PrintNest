-- QuickXerox Phase 4: RLS Policies for Operations, Print Agents, Payments & Receipts

ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_agent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

-- order_status_history
DROP POLICY IF EXISTS order_status_history_select_owner_or_admin ON public.order_status_history;
CREATE POLICY order_status_history_select_owner_or_admin
  ON public.order_status_history FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = order_status_history.shop_id AND s.owner_id = auth.uid()
    )
  );

-- print_agents
DROP POLICY IF EXISTS print_agents_select_owner_or_admin ON public.print_agents;
CREATE POLICY print_agents_select_owner_or_admin
  ON public.print_agents FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = print_agents.shop_id AND s.owner_id = auth.uid()
    )
  );

-- print_jobs
DROP POLICY IF EXISTS print_jobs_select_owner_or_admin ON public.print_jobs;
CREATE POLICY print_jobs_select_owner_or_admin
  ON public.print_jobs FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = print_jobs.shop_id AND s.owner_id = auth.uid()
    )
  );

-- print_agent_events
DROP POLICY IF EXISTS print_agent_events_select_owner_or_admin ON public.print_agent_events;
CREATE POLICY print_agent_events_select_owner_or_admin
  ON public.print_agent_events FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = print_agent_events.shop_id AND s.owner_id = auth.uid()
    )
  );

-- payments
DROP POLICY IF EXISTS payments_select_owner_or_admin ON public.payments;
CREATE POLICY payments_select_owner_or_admin
  ON public.payments FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = payments.shop_id AND s.owner_id = auth.uid()
    )
  );

-- payment_attempts
DROP POLICY IF EXISTS payment_attempts_select_owner_or_admin ON public.payment_attempts;
CREATE POLICY payment_attempts_select_owner_or_admin
  ON public.payment_attempts FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = payment_attempts.shop_id AND s.owner_id = auth.uid()
    )
  );

-- payment_webhook_events (Admin only)
DROP POLICY IF EXISTS webhook_events_admin_only ON public.payment_webhook_events;
CREATE POLICY webhook_events_admin_only
  ON public.payment_webhook_events FOR SELECT
  USING (public.is_platform_admin());

-- receipts
DROP POLICY IF EXISTS receipts_select_owner_or_admin ON public.receipts;
CREATE POLICY receipts_select_owner_or_admin
  ON public.receipts FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = receipts.shop_id AND s.owner_id = auth.uid()
    )
  );
