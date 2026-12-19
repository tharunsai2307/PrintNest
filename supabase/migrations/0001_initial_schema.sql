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
