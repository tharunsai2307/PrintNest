-- QuickXerox SQL Batch: 02_phase2_onboarding_and_storage.sql


-- SOURCE: 0003_phase2_onboarding.sql

-- QuickXerox Phase 2: Shop Onboarding, Payment Profiles, Verification Documents & Review History

-- ---------------------------------------------------------------------------
-- 1. Extend Enum Types
-- ---------------------------------------------------------------------------
ALTER TYPE public.shop_status ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';
ALTER TYPE public.shop_status ADD VALUE IF NOT EXISTS 'ACTIVE';

ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'DRAFT';
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'PENDING_REVIEW';
ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'CHANGES_REQUESTED';

ALTER TYPE public.service_type ADD VALUE IF NOT EXISTS 'OTHER';

DO $$ BEGIN
  CREATE TYPE public.pricing_unit AS ENUM ('PER_PAGE', 'PER_DOCUMENT', 'PER_SHEET');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.document_type AS ENUM (
    'BUSINESS_LICENSE',
    'OWNER_ID_PROOF',
    'SHOP_PHOTO',
    'TAX_CERTIFICATE',
    'UPI_QR_IMAGE',
    'OTHER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. Update shops & shop_applications for Phase 2 workflows
-- ---------------------------------------------------------------------------
ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;

ALTER TABLE public.shop_applications
  ADD COLUMN IF NOT EXISTS reference_number TEXT UNIQUE;

ALTER TABLE public.shop_applications
  ALTER COLUMN submitted_at DROP NOT NULL,
  ALTER COLUMN submitted_at DROP DEFAULT;

UPDATE public.shop_applications
SET reference_number = 'QX-' || upper(substring(id::text from 1 for 8))
WHERE reference_number IS NULL;

ALTER TABLE public.shop_applications
  ALTER COLUMN reference_number SET NOT NULL;

-- Prevent duplicate active applications for the same shop
CREATE UNIQUE INDEX IF NOT EXISTS uq_shop_active_application
  ON public.shop_applications(shop_id)
  WHERE application_status <> 'REJECTED';

-- ---------------------------------------------------------------------------
-- 3. Update shop_pricing for INR currency & configurable pricing units
-- ---------------------------------------------------------------------------
ALTER TABLE public.shop_pricing
  ADD COLUMN IF NOT EXISTS pricing_unit public.pricing_unit NOT NULL DEFAULT 'PER_PAGE',
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  ADD COLUMN IF NOT EXISTS custom_label TEXT;

-- ---------------------------------------------------------------------------
-- 4. shop_payment_profiles (Dedicated restricted financial table)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_payment_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL UNIQUE REFERENCES public.shops(id) ON DELETE CASCADE,
  upi_id TEXT NOT NULL,
  payee_name TEXT NOT NULL,
  upi_qr_document_id UUID,
  account_holder_name TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number_encrypted TEXT NOT NULL,
  account_number_last4 TEXT NOT NULL CHECK (char_length(account_number_last4) = 4),
  ifsc_code TEXT NOT NULL CHECK (ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_payment_profiles_shop_id
  ON public.shop_payment_profiles(shop_id);

DROP TRIGGER IF EXISTS trg_shop_payment_profiles_updated_at ON public.shop_payment_profiles;
CREATE TRIGGER trg_shop_payment_profiles_updated_at
  BEFORE UPDATE ON public.shop_payment_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. shop_documents (Private verification document metadata)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  application_id UUID NOT NULL REFERENCES public.shop_applications(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  document_type public.document_type NOT NULL,
  file_name TEXT NOT NULL CHECK (char_length(trim(file_name)) > 0),
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  storage_bucket TEXT NOT NULL DEFAULT 'shop-verification-docs',
  storage_path TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_documents_shop_id ON public.shop_documents(shop_id);
CREATE INDEX IF NOT EXISTS idx_shop_documents_application_id ON public.shop_documents(application_id);
CREATE INDEX IF NOT EXISTS idx_shop_documents_owner_id ON public.shop_documents(owner_id);

DROP TRIGGER IF EXISTS trg_shop_documents_updated_at ON public.shop_documents;
CREATE TRIGGER trg_shop_documents_updated_at
  BEFORE UPDATE ON public.shop_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. application_review_history (Immutable submission & review timeline)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.application_review_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.shop_applications(id) ON DELETE CASCADE,
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (
    action IN ('SUBMITTED', 'RESUBMITTED', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED')
  ),
  from_status public.application_status,
  to_status public.application_status NOT NULL,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_review_history_application_id
  ON public.application_review_history(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_review_history_shop_id
  ON public.application_review_history(shop_id);

-- ---------------------------------------------------------------------------
-- 7. Trusted Server-Side Profile Provisioning Trigger for Owner Registration
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_phone TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'owner@quickxerox.local'), '@', 1)
  );
  v_phone := NULLIF(trim(NEW.raw_user_meta_data ->> 'phone'), '');

  -- Always assign SHOP_OWNER on public signup; never trust client metadata for role
  INSERT INTO public.profiles (id, full_name, email, phone, role, account_status)
  VALUES (
    NEW.id,
    v_full_name,
    COALESCE(NEW.email, ''),
    v_phone,
    'SHOP_OWNER',
    'ACTIVE'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();


-- SOURCE: 0004_phase2_rls_and_storage.sql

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

