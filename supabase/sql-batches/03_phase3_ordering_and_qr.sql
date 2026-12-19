-- QuickXerox SQL Batch: 03_phase3_ordering_and_qr.sql


-- SOURCE: 0005_phase3_ordering.sql

-- QuickXerox Phase 3: Shop QR Codes, Customer Temporary Uploads, Pricing Snapshots, Orders & Tracking

-- ---------------------------------------------------------------------------
-- 1. Extend shops with minimum_order_charge
-- ---------------------------------------------------------------------------
ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS minimum_order_charge NUMERIC(10, 2) NOT NULL DEFAULT 0
  CHECK (minimum_order_charge >= 0);

-- ---------------------------------------------------------------------------
-- 2. Phase 3 Enum Types
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.order_status AS ENUM (
    'CREATED',
    'AWAITING_PAYMENT',
    'CONFIRMED',
    'PRINTING',
    'SUBMITTED_TO_PRINTER',
    'READY_FOR_PICKUP',
    'COMPLETED',
    'CANCELLED',
    'EXPIRED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_method AS ENUM ('ONLINE_PAYMENT', 'PAY_AT_SHOP');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM (
    'PENDING',
    'PROCESSING',
    'PAID',
    'PAY_AT_SHOP',
    'FAILED',
    'REFUNDED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.order_file_status AS ENUM (
    'UPLOADING',
    'AVAILABLE',
    'DELETE_PENDING',
    'DELETED',
    'UPLOAD_FAILED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.print_orientation AS ENUM ('PORTRAIT', 'LANDSCAPE', 'AUTO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 3. shop_qr_codes (Stable public QR URLs per active shop)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  public_slug TEXT NOT NULL,
  qr_url TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1,
  deactivated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_active_qr
  ON public.shop_qr_codes(shop_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_shop_qr_codes_slug ON public.shop_qr_codes(public_slug);

DROP TRIGGER IF EXISTS trg_shop_qr_codes_updated_at ON public.shop_qr_codes;
CREATE TRIGGER trg_shop_qr_codes_updated_at
  BEFORE UPDATE ON public.shop_qr_codes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Order number sequence (Concurrency-safe)
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_order_number()
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  v_seq := nextval('public.order_number_seq');
  RETURN 'QX-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' || lpad(v_seq::text, 5, '0');
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. orders (Separate order_status and payment_status)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  order_number TEXT NOT NULL UNIQUE DEFAULT public.generate_order_number(),
  order_status public.order_status NOT NULL DEFAULT 'CREATED',
  payment_method public.payment_method NOT NULL,
  payment_status public.payment_status NOT NULL,
  subtotal_amount NUMERIC(10, 2) NOT NULL CHECK (subtotal_amount >= 0),
  minimum_order_charge NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (minimum_order_charge >= 0),
  total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  customer_note TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_shop_id ON public.orders(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_order_status ON public.orders(order_status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_shop_idempotency
  ON public.orders(shop_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. order_files (Zero-Persistent-Document Policy metadata)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  original_filename TEXT NOT NULL CHECK (char_length(trim(original_filename)) > 0),
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  page_count INTEGER NOT NULL CHECK (page_count >= 1),
  file_status public.order_file_status NOT NULL DEFAULT 'UPLOADING',
  storage_bucket TEXT NOT NULL DEFAULT 'customer-temp-docs',
  storage_key TEXT NOT NULL UNIQUE,
  deletion_requested_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_files_shop_id ON public.order_files(shop_id);
CREATE INDEX IF NOT EXISTS idx_order_files_order_id ON public.order_files(order_id);
CREATE INDEX IF NOT EXISTS idx_order_files_status ON public.order_files(file_status);

DROP TRIGGER IF EXISTS trg_order_files_updated_at ON public.order_files;
CREATE TRIGGER trg_order_files_updated_at
  BEFORE UPDATE ON public.order_files
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. order_items (Preferences & calculated quantities)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_file_id UUID NOT NULL REFERENCES public.order_files(id) ON DELETE RESTRICT,
  original_filename TEXT NOT NULL,
  service_type public.service_type NOT NULL,
  paper_size public.paper_size NOT NULL,
  print_mode public.print_mode NOT NULL,
  sidedness public.sidedness NOT NULL,
  orientation public.print_orientation NOT NULL DEFAULT 'PORTRAIT',
  copies INTEGER NOT NULL CHECK (copies >= 1 AND copies <= 500),
  page_selection TEXT NOT NULL DEFAULT 'ALL',
  selected_page_count INTEGER NOT NULL CHECK (selected_page_count >= 1),
  sheet_count INTEGER NOT NULL CHECK (sheet_count >= 1),
  billable_quantity INTEGER NOT NULL CHECK (billable_quantity >= 1),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  pricing_unit public.pricing_unit NOT NULL,
  line_total NUMERIC(10, 2) NOT NULL CHECK (line_total >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);

-- ---------------------------------------------------------------------------
-- 8. order_price_snapshots (Immutable financial audit record)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_price_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  shop_pricing_id UUID REFERENCES public.shop_pricing(id) ON DELETE SET NULL,
  unit_price NUMERIC(10, 2) NOT NULL,
  pricing_unit public.pricing_unit NOT NULL,
  service_type public.service_type NOT NULL,
  paper_size public.paper_size NOT NULL,
  print_mode public.print_mode NOT NULL,
  sidedness public.sidedness NOT NULL,
  page_count INTEGER NOT NULL,
  copies INTEGER NOT NULL,
  billable_quantity INTEGER NOT NULL,
  line_total NUMERIC(10, 2) NOT NULL,
  total_order_amount NUMERIC(10, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_price_snapshots_order_id
  ON public.order_price_snapshots(order_id);

-- ---------------------------------------------------------------------------
-- 9. order_tracking_tokens (Cryptographic token hashes for public tracking)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_tracking_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_tracking_tokens_hash
  ON public.order_tracking_tokens(token_hash);


-- SOURCE: 0006_phase3_rls_and_storage.sql

-- QuickXerox Phase 3: RLS Policies & Private Customer Temporary Document Storage

-- ---------------------------------------------------------------------------
-- Enable RLS on all Phase 3 tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.shop_qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_price_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_tracking_tokens ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- shop_qr_codes (Owner & Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS qr_codes_select_owner_or_admin ON public.shop_qr_codes;
CREATE POLICY qr_codes_select_owner_or_admin
  ON public.shop_qr_codes FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_qr_codes.shop_id
        AND s.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- orders (Owner of shop & Platform Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS orders_select_owner_or_admin ON public.orders;
CREATE POLICY orders_select_owner_or_admin
  ON public.orders FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = orders.shop_id
        AND s.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- order_files (Owner of shop & Platform Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS order_files_select_owner_or_admin ON public.order_files;
CREATE POLICY order_files_select_owner_or_admin
  ON public.order_files FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = order_files.shop_id
        AND s.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- order_items (Owner of shop & Platform Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS order_items_select_owner_or_admin ON public.order_items;
CREATE POLICY order_items_select_owner_or_admin
  ON public.order_items FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.shops s ON s.id = o.shop_id
      WHERE o.id = order_items.order_id
        AND s.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- order_price_snapshots (Owner of shop & Platform Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS price_snapshots_select_owner_or_admin ON public.order_price_snapshots;
CREATE POLICY price_snapshots_select_owner_or_admin
  ON public.order_price_snapshots FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      JOIN public.shops s ON s.id = o.shop_id
      WHERE o.id = order_price_snapshots.order_id
        AND s.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- order_tracking_tokens (No direct public/owner select; backend service_role only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS tracking_tokens_admin_only ON public.order_tracking_tokens;
CREATE POLICY tracking_tokens_admin_only
  ON public.order_tracking_tokens FOR SELECT
  USING (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Private Temporary Storage Bucket for Customer Documents
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'customer-temp-docs',
  'customer-temp-docs',
  false,
  26214400,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO NOTHING;

