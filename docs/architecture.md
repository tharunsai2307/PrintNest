# QuickXerox Architecture (Phase 1)

## High-Level System Architecture

```mermaid
flowchart LR
  OwnerAdmin["Shop Owner / Platform Admin\n(React + Vite + Tailwind)"] -->|Supabase Auth\nEmail/Password| SupaAuth["Supabase Auth\n(JWT Sessions)"]
  OwnerAdmin -->|REST + Bearer JWT| FastifyAPI["QuickXerox API\n(Fastify + TypeScript + Zod)"]
  FastifyAPI -->|Verify JWT & Query| SupaDB["PostgreSQL (Supabase)\nRLS + Tenant Isolation"]
  BootstrapCLI["Server-side Admin Bootstrap CLI"] -->|Service Role Key| SupaAuth
  BootstrapCLI -->|Provision PLATFORM_ADMIN| SupaDB
```

## Multi-Tenancy & Security Boundaries

1. **No Customer Accounts:** Walk-in customers will order via shop-specific QR URLs in later phases without registration or login.
2. **Role Separation:** `profiles.role` strictly distinguishes `SHOP_OWNER` and `PLATFORM_ADMIN`. Database triggers prevent public self-assignment of privileged roles.
3. **Tenant Isolation:** Every shop-owned table (`shops`, `shop_pricing`, `shop_applications`) is scoped by `owner_id` / `shop_id` and protected by PostgreSQL Row Level Security (`supabase/migrations/0002_rls_policies.sql`) as well as backend ownership helpers (`assertShopOwnership`).
4. **Admin Isolation:** `admin_audit_logs` is accessible only to `PLATFORM_ADMIN` via both RLS and API route guards.
