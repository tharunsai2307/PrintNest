# QuickXerox

**QuickXerox** is a multi-tenant SaaS platform that connects independent Xerox and printing shops with walk-in customers through shop-specific QR codes—without requiring customer accounts or app installations.

> **Current Status:** Phase 5 — Security Hardening, Automated Document Cleanup & Production Readiness.

## Architecture Overview

QuickXerox is organized as an npm workspaces monorepo:

- **Frontend (`apps/web`)**: React, TypeScript, Vite, Tailwind CSS, shadcn/ui-style components, React Router, TanStack Query, Zod, and Lucide icons.
- **Backend (`apps/api`)**: Node.js, TypeScript, Fastify REST API (`/api/v1`), Zod validation, structured Pino logging, and Supabase JWT verification.
- **Shared (`packages/shared`)**: Reusable TypeScript domain types, enums, API response contracts, and Zod schemas.
- **Database (`supabase/migrations`)**: PostgreSQL schema migrations with UUID primary keys, constraints, indexes, privilege-escalation guards, and Row Level Security (RLS).

See [docs/architecture.md](docs/architecture.md) for the system diagram and security boundaries.

## Repository Structure

```text
PrintNest/
├── apps/
│   ├── api/                 # Fastify REST API & admin bootstrap script
│   └── web/                 # React + Vite + Tailwind + shadcn/ui frontend
├── packages/
│   └── shared/              # Shared TypeScript types & Zod schemas
├── supabase/
│   └── migrations/          # SQL schema and RLS policies
├── docs/
│   └── architecture.md      # Architecture diagram & notes
├── .env.example             # Safe environment variable template
├── .gitignore
├── package.json             # npm workspaces configuration
└── README.md
```

## Prerequisites

- **Node.js** `>= 20.0.0` (verified on `v24.15.0`)
- **npm** `>= 10.0.0` (verified on `11.12.1`)
- A **Supabase** project (for PostgreSQL and Supabase Auth)

## Local Setup Instructions

1. **Install dependencies** from the repository root:

   ```bash
   npm install
   ```

2. **Configure environment variables:**

   Copy `.env.example` into `apps/api/.env` and `apps/web/.env` and fill in your Supabase project credentials:

   - `apps/api/.env`: `PORT`, `CORS_ORIGIN`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `apps/web/.env`: `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`

   > **Security:** Never expose `SUPABASE_SERVICE_ROLE_KEY` in `apps/web/.env` or commit `.env` files.

3. **Run database migrations:**

   Apply the SQL files in `supabase/migrations/` in order against your Supabase PostgreSQL database (via Supabase CLI `supabase db push` or the Supabase SQL Editor):

   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_rls_policies.sql`
   3. `supabase/migrations/0003_phase2_onboarding.sql`
   4. `supabase/migrations/0004_phase2_rls_and_storage.sql`
   5. `supabase/migrations/0005_phase3_ordering.sql`
   6. `supabase/migrations/0006_phase3_rls_and_storage.sql`
   7. `supabase/migrations/0007_phase4_operations.sql`
   8. `supabase/migrations/0008_phase4_rls.sql`
   9. `supabase/migrations/0009_phase5_hardening.sql`

See [docs/deployment.md](docs/deployment.md) for production deployment, Razorpay webhook setup, storage retention notes, and Windows Print Agent installation.

4. **Bootstrap the first Platform Administrator (optional, server-side only):**

   Set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, and `BOOTSTRAP_ADMIN_NAME` in `apps/api/.env`, then run:

   ```bash
   npm run bootstrap:admin --workspace=apps/api
   ```

## Development Commands

```bash
# Build shared types first
npm run build:shared

# Start Fastify API (http://localhost:4000)
npm run dev:api

# Start Vite React frontend (http://localhost:5173)
npm run dev:web

# Typecheck all workspaces
npm run typecheck

# Production build all workspaces
npm run build
```

## Implemented Scope (Phase 2)

- **Database:** `profiles`, `shops`, `shop_applications`, `shop_pricing`, `shop_payment_profiles` (encrypted bank accounts), `shop_documents`, `application_review_history`, `admin_audit_logs`, private `shop-verification-docs` bucket, and RLS policies.
- **API (`/api/v1`):** Auth/health endpoints, full Owner application lifecycle (`/owner/applications/*`), Admin verification console (`/admin/applications/*`, `/admin/shops`, `/admin/audit-logs`), Redis caching & rate limiting, and authenticated WebSocket notifications (`/api/v1/ws`).
- **Infrastructure:** Dockerfiles, `docker-compose.yml` (Redis + API + Web), and Kubernetes manifests in [infra/k8s/quickxerox.yaml](infra/k8s/quickxerox.yaml).
- **Frontend:** Public landing page (`/`), Owner registration (`/register`), Sign-in (`/login`), Forgot password (`/forgot-password`), multi-step Shop Owner application wizard (`/owner`), and Platform Admin verification console (`/admin/*`).
- **Deferred to Phase 3+:** Shop activation, QR generation, customer ordering, customer document uploads, payment gateway/cash confirmation, print queue, and desktop printing agent.
