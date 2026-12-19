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
