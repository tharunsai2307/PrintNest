-- QuickXerox SQL Batch: 04_phase4_operations_payments_printing.sql


-- SOURCE: 0007_phase4_operations.sql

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
-- 6. Atomic, Race-Safe Order Creation RPC (Fixes Phase 3 Part 1B)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_atomic(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shop_id UUID := (p_payload ->> 'shop_id')::UUID;
  v_idempotency_key TEXT := NULLIF(trim(p_payload ->> 'idempotency_key'), '');
  v_payment_method public.payment_method := (p_payload ->> 'payment_method')::public.payment_method;
  v_payment_status public.payment_status := (p_payload ->> 'payment_status')::public.payment_status;
  v_order_status public.order_status := (p_payload ->> 'order_status')::public.order_status;
  v_subtotal NUMERIC(10, 2) := (p_payload ->> 'subtotal_amount')::NUMERIC(10, 2);
  v_min_charge NUMERIC(10, 2) := (p_payload ->> 'minimum_order_charge')::NUMERIC(10, 2);
  v_total NUMERIC(10, 2) := (p_payload ->> 'total_amount')::NUMERIC(10, 2);
  v_customer_note TEXT := NULLIF(trim(p_payload ->> 'customer_note'), '');
  v_token_hash TEXT := p_payload ->> 'token_hash';
  v_existing_order RECORD;
  v_order RECORD;
  v_item JSONB;
  v_file RECORD;
  v_inserted_item_id UUID;
BEGIN
  -- 1. Race-safe idempotency check
  IF v_idempotency_key IS NOT NULL THEN
    SELECT id, order_number, order_status, payment_method, payment_status, total_amount
    INTO v_existing_order
    FROM public.orders
    WHERE shop_id = v_shop_id AND idempotency_key = v_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'duplicate', true,
        'id', v_existing_order.id,
        'order_number', v_existing_order.order_number,
        'order_status', v_existing_order.order_status,
        'payment_method', v_existing_order.payment_method,
        'payment_status', v_existing_order.payment_status,
        'total_amount', v_existing_order.total_amount
      );
    END IF;
  END IF;

  -- 2. Lock and validate every referenced order_file
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_payload -> 'items')
  LOOP
    SELECT id, shop_id, order_id, file_status
    INTO v_file
    FROM public.order_files
    WHERE id = (v_item ->> 'order_file_id')::UUID
    FOR UPDATE;

    IF NOT FOUND OR v_file.shop_id <> v_shop_id THEN
      RAISE EXCEPTION 'INVALID_ORDER_FILE';
    END IF;
    IF v_file.file_status <> 'AVAILABLE' THEN
      RAISE EXCEPTION 'FILE_UNAVAILABLE';
    END IF;
    IF v_file.order_id IS NOT NULL THEN
      RAISE EXCEPTION 'FILE_ALREADY_ORDERED';
    END IF;
  END LOOP;

  -- 3. Insert order
  INSERT INTO public.orders (
    shop_id,
    order_status,
    payment_method,
    payment_status,
    subtotal_amount,
    minimum_order_charge,
    total_amount,
    currency,
    customer_note,
    idempotency_key
  )
  VALUES (
    v_shop_id,
    v_order_status,
    v_payment_method,
    v_payment_status,
    v_subtotal,
    v_min_charge,
    v_total,
    'INR',
    v_customer_note,
    v_idempotency_key
  )
  RETURNING * INTO v_order;

  -- 4. Insert order_items, snapshots & link order_files
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_payload -> 'items')
  LOOP
    INSERT INTO public.order_items (
      order_id,
      order_file_id,
      original_filename,
      service_type,
      paper_size,
      print_mode,
      sidedness,
      orientation,
      copies,
      page_selection,
      selected_page_count,
      sheet_count,
      billable_quantity,
      unit_price,
      pricing_unit,
      line_total,
      currency
    )
    VALUES (
      v_order.id,
      (v_item ->> 'order_file_id')::UUID,
      v_item ->> 'original_filename',
      (v_item ->> 'service_type')::public.service_type,
      (v_item ->> 'paper_size')::public.paper_size,
      (v_item ->> 'print_mode')::public.print_mode,
      (v_item ->> 'sidedness')::public.sidedness,
      (v_item ->> 'orientation')::public.print_orientation,
      (v_item ->> 'copies')::INTEGER,
      v_item ->> 'page_selection',
      (v_item ->> 'selected_page_count')::INTEGER,
      (v_item ->> 'sheet_count')::INTEGER,
      (v_item ->> 'billable_quantity')::INTEGER,
      (v_item ->> 'unit_price')::NUMERIC(10, 2),
      (v_item ->> 'pricing_unit')::public.pricing_unit,
      (v_item ->> 'line_total')::NUMERIC(10, 2),
      'INR'
    )
    RETURNING id INTO v_inserted_item_id;

    INSERT INTO public.order_price_snapshots (
      order_id,
      order_item_id,
      shop_pricing_id,
      unit_price,
      pricing_unit,
      service_type,
      paper_size,
      print_mode,
      sidedness,
      page_count,
      copies,
      billable_quantity,
      line_total,
      total_order_amount,
      currency
    )
    VALUES (
      v_order.id,
      v_inserted_item_id,
      NULLIF(v_item ->> 'shop_pricing_id', '')::UUID,
      (v_item ->> 'unit_price')::NUMERIC(10, 2),
      (v_item ->> 'pricing_unit')::public.pricing_unit,
      (v_item ->> 'service_type')::public.service_type,
      (v_item ->> 'paper_size')::public.paper_size,
      (v_item ->> 'print_mode')::public.print_mode,
      (v_item ->> 'sidedness')::public.sidedness,
      (v_item ->> 'selected_page_count')::INTEGER,
      (v_item ->> 'copies')::INTEGER,
      (v_item ->> 'billable_quantity')::INTEGER,
      (v_item ->> 'line_total')::NUMERIC(10, 2),
      v_total,
      'INR'
    );

    UPDATE public.order_files
    SET order_id = v_order.id
    WHERE id = (v_item ->> 'order_file_id')::UUID;
  END LOOP;

  -- 5. Insert tracking token hash & initial order status history
  INSERT INTO public.order_tracking_tokens (order_id, token_hash)
  VALUES (v_order.id, v_token_hash);

  INSERT INTO public.order_status_history (
    order_id,
    shop_id,
    actor_type,
    from_status,
    to_status,
    remarks
  )
  VALUES (
    v_order.id,
    v_shop_id,
    'CUSTOMER',
    NULL,
    v_order_status,
    'Order placed via shop QR page'
  );

  RETURN jsonb_build_object(
    'duplicate', false,
    'id', v_order.id,
    'order_number', v_order.order_number,
    'order_status', v_order.order_status,
    'payment_method', v_order.payment_method,
    'payment_status', v_order.payment_status,
    'total_amount', v_order.total_amount
  );
END;
$$;


-- SOURCE: 0008_phase4_rls.sql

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

