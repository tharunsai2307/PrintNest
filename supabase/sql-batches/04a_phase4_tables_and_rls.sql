-- QuickXerox SQL Batch: 04a_phase4_tables_and_rls.sql

-- QuickXerox Phase 4: Shop Operations, Order State History, Print Agents/Jobs, Payments & Receipts

-- ---------------------------------------------------------------------------
-- 1. Order Status History (Auditable state machine transitions)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_type TEXT NOT NULL CHECK (
    actor_type IN ('CUSTOMER', 'SHOP_OWNER', 'PRINT_AGENT', 'PAYMENT_SYSTEM', 'PLATFORM_ADMIN')
  ),
  from_status public.order_status,
  to_status public.order_status NOT NULL,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_id
  ON public.order_status_history(order_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_order_status_history_shop_id
  ON public.order_status_history(shop_id);

-- ---------------------------------------------------------------------------
-- 2. Print Agents (Revocable shop-scoped Windows Print Agent credentials)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.print_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  agent_name TEXT NOT NULL CHECK (char_length(trim(agent_name)) > 0),
  machine_name TEXT,
  credential_hash TEXT NOT NULL UNIQUE,
  credential_prefix TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_online BOOLEAN NOT NULL DEFAULT false,
  printers JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_seen_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_agents_shop_id ON public.print_agents(shop_id);
CREATE INDEX IF NOT EXISTS idx_print_agents_active ON public.print_agents(shop_id, is_active);

DROP TRIGGER IF EXISTS trg_print_agents_updated_at ON public.print_agents;
CREATE TRIGGER trg_print_agents_updated_at
  BEFORE UPDATE ON public.print_agents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Print Jobs (Idempotent job dispatch & spooler tracking)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.print_job_status AS ENUM (
    'CREATED',
    'DISPATCHED',
    'AGENT_RECEIVED',
    'SUBMITTED_TO_SPOOLER',
    'FAILED',
    'COMPLETED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.print_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  order_file_id UUID NOT NULL REFERENCES public.order_files(id) ON DELETE RESTRICT,
  agent_id UUID REFERENCES public.print_agents(id) ON DELETE SET NULL,
  job_status public.print_job_status NOT NULL DEFAULT 'CREATED',
  attempt_number INTEGER NOT NULL DEFAULT 1,
  printer_name TEXT,
  spooler_job_id TEXT,
  error_message TEXT,
  dispatched_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate active print jobs for the same order item
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_print_job_per_item
  ON public.print_jobs(order_item_id)
  WHERE job_status IN ('CREATED', 'DISPATCHED', 'AGENT_RECEIVED', 'SUBMITTED_TO_SPOOLER', 'COMPLETED');

CREATE INDEX IF NOT EXISTS idx_print_jobs_shop_id ON public.print_jobs(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_print_jobs_order_id ON public.print_jobs(order_id);

DROP TRIGGER IF EXISTS trg_print_jobs_updated_at ON public.print_jobs;
CREATE TRIGGER trg_print_jobs_updated_at
  BEFORE UPDATE ON public.print_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Print Agent Events
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.print_agent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES public.print_agents(id) ON DELETE CASCADE,
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  print_job_id UUID REFERENCES public.print_jobs(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_agent_events_agent_id
  ON public.print_agent_events(agent_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Payments, Attempts, Webhook Events & Immutable Receipts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('OFFLINE', 'RAZORPAY')),
  method TEXT NOT NULL CHECK (method IN ('CASH', 'UPI_OFFLINE', 'CARD_OFFLINE', 'ONLINE_PAYMENT')),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status public.payment_status NOT NULL DEFAULT 'PENDING',
  provider_order_id TEXT,
  provider_payment_id TEXT,
  reference_number TEXT,
  confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_paid_payment_per_order
  ON public.payments(order_id)
  WHERE status = 'PAID';

CREATE INDEX IF NOT EXISTS idx_payments_shop_id ON public.payments(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON public.payments(order_id);

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  status public.payment_status NOT NULL,
  provider_order_id TEXT,
  provider_payment_id TEXT,
  error_code TEXT,
  error_description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_payment_id ON public.payment_attempts(payment_id);

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_webhook_provider_event UNIQUE (provider, event_id)
);

CREATE SEQUENCE IF NOT EXISTS public.receipt_number_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_receipt_number()
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  v_seq := nextval('public.receipt_number_seq');
  RETURN 'RCP-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' || lpad(v_seq::text, 5, '0');
END;
$$;

CREATE TABLE IF NOT EXISTS public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE DEFAULT public.generate_receipt_number(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL UNIQUE REFERENCES public.payments(id) ON DELETE RESTRICT,
  amount_paid NUMERIC(10, 2) NOT NULL CHECK (amount_paid >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  payment_method TEXT NOT NULL,
  payment_reference TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_receipts_shop_id ON public.receipts(shop_id, issued_at DESC);

-- ---------------------------------------------------------------------------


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

