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
