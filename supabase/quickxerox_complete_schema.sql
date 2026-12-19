-- QuickXerox Complete Database Schema (Consolidated Phases 1-5)
-- Run this single file in the Supabase SQL Editor to create all tables, functions, triggers, RLS policies, and private storage buckets.



-- ============================================================================
-- SOURCE: 0001_initial_schema.sql
-- ============================================================================

-- QuickXerox Phase 1: Initial Database Schema
-- Multi-tenant PostgreSQL schema for Supabase

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Enum Types
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('SHOP_OWNER', 'PLATFORM_ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.account_status AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.shop_status AS ENUM (
    'DRAFT',
    'PENDING_REVIEW',
    'APPROVED',
    'REJECTED',
    'SUSPENDED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.application_status AS ENUM (
    'PENDING',
    'UNDER_REVIEW',
    'APPROVED',
    'REJECTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.service_type AS ENUM (
    'PRINTING',
    'PHOTOCOPY',
    'LAMINATION',
    'BINDING'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.paper_size AS ENUM ('A4', 'A3', 'LETTER', 'LEGAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.print_mode AS ENUM ('BLACK_AND_WHITE', 'COLOR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.sidedness AS ENUM ('SINGLE_SIDED', 'DOUBLE_SIDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Shared Trigger Function: updated_at
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. profiles (Shop Owners & Platform Admins only; no customer accounts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role public.user_role NOT NULL DEFAULT 'SHOP_OWNER',
  account_status public.account_status NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_account_status ON public.profiles(account_status);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. shops (Independent tenant entities)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  shop_name TEXT NOT NULL CHECK (char_length(trim(shop_name)) > 0),
  public_slug TEXT NOT NULL UNIQUE CHECK (public_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description TEXT,
  contact_number TEXT NOT NULL,
  email TEXT,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pincode TEXT NOT NULL,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  opening_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  shop_status public.shop_status NOT NULL DEFAULT 'DRAFT',
  is_accepting_orders BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shops_owner_id ON public.shops(owner_id);
CREATE INDEX IF NOT EXISTS idx_shops_shop_status ON public.shops(shop_status);
CREATE INDEX IF NOT EXISTS idx_shops_city ON public.shops(city);

DROP TRIGGER IF EXISTS trg_shops_updated_at ON public.shops;
CREATE TRIGGER trg_shops_updated_at
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. shop_applications (Onboarding & verification workflow)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  application_status public.application_status NOT NULL DEFAULT 'PENDING',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_applications_shop_id ON public.shop_applications(shop_id);
CREATE INDEX IF NOT EXISTS idx_shop_applications_status ON public.shop_applications(application_status);
CREATE INDEX IF NOT EXISTS idx_shop_applications_reviewed_by ON public.shop_applications(reviewed_by);

DROP TRIGGER IF EXISTS trg_shop_applications_updated_at ON public.shop_applications;
CREATE TRIGGER trg_shop_applications_updated_at
  BEFORE UPDATE ON public.shop_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. admin_audit_logs (Immutable platform governance log)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (char_length(trim(action)) > 0),
  target_type TEXT NOT NULL CHECK (char_length(trim(target_type)) > 0),
  target_id UUID,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_id ON public.admin_audit_logs(admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target ON public.admin_audit_logs(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON public.admin_audit_logs(created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. shop_pricing (Per-shop configurable pricing matrix)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_pricing (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  service_type public.service_type NOT NULL,
  paper_size public.paper_size NOT NULL,
  print_mode public.print_mode NOT NULL,
  sidedness public.sidedness NOT NULL,
  price_per_page NUMERIC(10, 2) NOT NULL CHECK (price_per_page >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_shop_pricing_matrix UNIQUE (
    shop_id,
    service_type,
    paper_size,
    print_mode,
    sidedness
  )
);

CREATE INDEX IF NOT EXISTS idx_shop_pricing_shop_id ON public.shop_pricing(shop_id);
CREATE INDEX IF NOT EXISTS idx_shop_pricing_active ON public.shop_pricing(shop_id, is_active);

DROP TRIGGER IF EXISTS trg_shop_pricing_updated_at ON public.shop_pricing;
CREATE TRIGGER trg_shop_pricing_updated_at
  BEFORE UPDATE ON public.shop_pricing
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ============================================================================
-- SOURCE: 0002_rls_policies.sql
-- ============================================================================

-- QuickXerox Phase 1: Row Level Security (RLS) & Tenant Isolation Policies

-- ---------------------------------------------------------------------------
-- Security-definer helper functions to avoid RLS recursion
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'PLATFORM_ADMIN'
      AND account_status = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_shop_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'SHOP_OWNER'
      AND account_status = 'ACTIVE'
  );
$$;

-- Prevent non-service-role users from self-escalating role or account_status
CREATE OR REPLACE FUNCTION public.guard_profile_privilege_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role <> 'SHOP_OWNER' OR NEW.account_status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'Cannot self-assign privileged role or non-default account status';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Only platform administrators can modify role or account_status';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileges ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileges
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privilege_fields();

-- ---------------------------------------------------------------------------
-- Enable RLS on all tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_pricing ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Policies: profiles
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE
  USING (id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (id = auth.uid() OR public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Policies: shops (Strict tenant isolation by owner_id)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS shops_select_owner_or_admin ON public.shops;
CREATE POLICY shops_select_owner_or_admin
  ON public.shops FOR SELECT
  USING (owner_id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS shops_insert_owner ON public.shops;
CREATE POLICY shops_insert_owner
  ON public.shops FOR INSERT
  WITH CHECK (owner_id = auth.uid() AND public.is_active_shop_owner());

DROP POLICY IF EXISTS shops_update_owner_or_admin ON public.shops;
CREATE POLICY shops_update_owner_or_admin
  ON public.shops FOR UPDATE
  USING (owner_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (owner_id = auth.uid() OR public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Policies: shop_applications
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS shop_applications_select_owner_or_admin ON public.shop_applications;
CREATE POLICY shop_applications_select_owner_or_admin
  ON public.shop_applications FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shops s
      WHERE s.id = shop_applications.shop_id
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS shop_applications_admin_manage ON public.shop_applications;
CREATE POLICY shop_applications_admin_manage
  ON public.shop_applications FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Policies: admin_audit_logs (Platform Admin ONLY)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admin_audit_logs_admin_select ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_admin_select
  ON public.admin_audit_logs FOR SELECT
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS admin_audit_logs_admin_insert ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_admin_insert
  ON public.admin_audit_logs FOR INSERT
  WITH CHECK (public.is_platform_admin() AND admin_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Policies: shop_pricing (Tenant isolated by shop ownership)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS shop_pricing_select_owner_or_admin ON public.shop_pricing;
CREATE POLICY shop_pricing_select_owner_or_admin
  ON public.shop_pricing FOR SELECT
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.shops s
      WHERE s.id = shop_pricing.shop_id
        AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS shop_pricing_manage_owner ON public.shop_pricing;
CREATE POLICY shop_pricing_manage_owner
  ON public.shop_pricing FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.shops s
      WHERE s.id = shop_pricing.shop_id
        AND s.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.shops s
      WHERE s.id = shop_pricing.shop_id
        AND s.owner_id = auth.uid()
    )
  );


-- ============================================================================
-- SOURCE: 0003_phase2_onboarding.sql
-- ============================================================================

-- QuickXerox Phase 2: Shop Onboarding, Payment Profiles, Verification Documents & Review History

-- ---------------------------------------------------------------------------
-- 1. Extend Enum Types
-- ---------------------------------------------------------------------------
ALTER TYPE public.shop_status ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL';
ALTER TYPE public.shop_status ADD VALUE IF NOT EXISTS 'ACTIVE';

ALTER TYPE public.application_status ADD VALUE IF NOT EXISTS 'DRAFT';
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
  WHERE application_status IN ('DRAFT', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'APPROVED');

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


-- ============================================================================
-- SOURCE: 0004_phase2_rls_and_storage.sql
-- ============================================================================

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


-- ============================================================================
-- SOURCE: 0005_phase3_ordering.sql
-- ============================================================================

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


-- ============================================================================
-- SOURCE: 0006_phase3_rls_and_storage.sql
-- ============================================================================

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


-- ============================================================================
-- SOURCE: 0007_phase4_operations.sql
-- ============================================================================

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


-- ============================================================================
-- SOURCE: 0008_phase4_rls.sql
-- ============================================================================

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


-- ============================================================================
-- SOURCE: 0009_phase5_hardening.sql
-- ============================================================================

-- QuickXerox Phase 5: Security Hardening, Webhook Recovery & Document Cleanup

-- ---------------------------------------------------------------------------
-- 1. Harden SECURITY DEFINER functions & revoke public/anon/authenticated RPC access
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_order_atomic(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(JSONB) TO service_role;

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
ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'PROCESSED'
    CHECK (status IN ('PROCESSING', 'PROCESSED', 'FAILED')),
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

