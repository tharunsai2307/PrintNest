-- QuickXerox SQL Batch: 05_phase5_hardening_and_cleanup.sql


-- SOURCE: 0009_phase5_hardening.sql

-- QuickXerox Phase 5: Security Hardening, Webhook Recovery & Document Cleanup

ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'PENDING_REVIEW';

-- ---------------------------------------------------------------------------
-- 1. Harden SECURITY DEFINER functions & revoke public/anon/authenticated RPC access
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- Replace create_order_atomic with full server-side shop/QR/amount validation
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
  v_shop RECORD;
  v_qr_active BOOLEAN;
  v_existing_order RECORD;
  v_order RECORD;
  v_item JSONB;
  v_file RECORD;
  v_inserted_item_id UUID;
BEGIN
  IF v_subtotal < 0 OR v_min_charge < 0 OR v_total < 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  -- Verify shop is ACTIVE and accepting orders, and has an active QR code
  SELECT id, shop_status, is_accepting_orders
  INTO v_shop
  FROM public.shops
  WHERE id = v_shop_id;

  IF NOT FOUND OR v_shop.shop_status <> 'ACTIVE' OR NOT v_shop.is_accepting_orders THEN
    RAISE EXCEPTION 'SHOP_UNAVAILABLE';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.shop_qr_codes
    WHERE shop_id = v_shop_id AND is_active = true
  ) INTO v_qr_active;

  IF NOT v_qr_active THEN
    RAISE EXCEPTION 'QR_INACTIVE';
  END IF;

  -- Race-safe idempotency check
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

  -- Lock and validate every referenced order_file
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_payload -> 'items')
  LOOP
    SELECT id, shop_id, order_id, file_status, deleted_at
    INTO v_file
    FROM public.order_files
    WHERE id = (v_item ->> 'order_file_id')::UUID
    FOR UPDATE;

    IF NOT FOUND OR v_file.shop_id <> v_shop_id THEN
      RAISE EXCEPTION 'INVALID_ORDER_FILE';
    END IF;
    IF v_file.file_status <> 'AVAILABLE' OR v_file.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'FILE_UNAVAILABLE';
    END IF;
    IF v_file.order_id IS NOT NULL THEN
      RAISE EXCEPTION 'FILE_ALREADY_ORDERED';
    END IF;
  END LOOP;

  -- Insert order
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

  -- Insert order_items, snapshots & link order_files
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

REVOKE ALL ON FUNCTION public.create_order_atomic(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(JSONB) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Zero-Persistent-Document Cleanup Retry & Tracking Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.order_files
  ADD COLUMN IF NOT EXISTS cleanup_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cleanup_last_error TEXT,
  ADD COLUMN IF NOT EXISTS cleanup_next_retry_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_order_files_cleanup_queue
  ON public.order_files(file_status, cleanup_next_retry_at)
  WHERE file_status = 'DELETE_PENDING';

-- ---------------------------------------------------------------------------
-- 3. Webhook Processing Status & Retry Recovery Columns
-- ---------------------------------------------------------------------------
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

ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'PROCESSED'
    CHECK (status IN ('PROCESSING', 'PROCESSED', 'FAILED')),
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

