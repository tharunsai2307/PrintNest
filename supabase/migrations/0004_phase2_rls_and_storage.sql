-- QuickXerox Phase 2: RLS Policies for New Tables & Private Verification Storage

-- ---------------------------------------------------------------------------
-- Enable RLS on Phase 2 Tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.shop_payment_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_review_history ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Policies: shop_payment_profiles (Owner of shop & Platform Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS payment_profiles_select_owner_or_admin ON public.shop_payment_profiles;
CREATE POLICY payment_profiles_select_owner_or_admin
  ON public.shop_payment_profiles FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_payment_profiles.shop_id
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS payment_profiles_manage_owner ON public.shop_payment_profiles;
CREATE POLICY payment_profiles_manage_owner
  ON public.shop_payment_profiles FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_payment_profiles.shop_id
        AND s.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_payment_profiles.shop_id
        AND s.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Policies: shop_documents (Owner & Platform Admin only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS shop_documents_select_owner_or_admin ON public.shop_documents;
CREATE POLICY shop_documents_select_owner_or_admin
  ON public.shop_documents FOR SELECT
  USING (
    public.is_platform_admin()
    OR owner_id = auth.uid()
  );

DROP POLICY IF EXISTS shop_documents_insert_owner ON public.shop_documents;
CREATE POLICY shop_documents_insert_owner
  ON public.shop_documents FOR INSERT
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_documents.shop_id
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS shop_documents_delete_owner ON public.shop_documents;
CREATE POLICY shop_documents_delete_owner
  ON public.shop_documents FOR DELETE
  USING (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Policies: application_review_history (Owner read-only for own shop, Admin read/insert)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS review_history_select_owner_or_admin ON public.application_review_history;
CREATE POLICY review_history_select_owner_or_admin
  ON public.application_review_history FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = application_review_history.shop_id
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS review_history_insert_authenticated ON public.application_review_history;
CREATE POLICY review_history_insert_authenticated
  ON public.application_review_history FOR INSERT
  WITH CHECK (
    reviewer_id = auth.uid()
    AND (
      public.is_platform_admin()
      OR EXISTS (
        SELECT 1 FROM public.shops s
        WHERE s.id = application_review_history.shop_id
          AND s.owner_id = auth.uid()
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Private Storage Bucket for Shop Verification Documents
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'shop-verification-docs',
  'shop-verification-docs',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS storage_docs_select_owner_or_admin ON storage.objects;
CREATE POLICY storage_docs_select_owner_or_admin
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'shop-verification-docs'
    AND (
      public.is_platform_admin()
      OR (storage.foldername(name))[1] = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS storage_docs_insert_owner ON storage.objects;
CREATE POLICY storage_docs_insert_owner
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'shop-verification-docs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS storage_docs_delete_owner ON storage.objects;
CREATE POLICY storage_docs_delete_owner
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'shop-verification-docs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
