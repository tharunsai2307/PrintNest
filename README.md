# QuickXerox

**QuickXerox** is a multi-tenant SaaS platform that connects independent Xerox and printing shops with walk-in customers through shop-specific QR codes—without requiring customer accounts or app installations.

> **Current Status:** Phase 1 — Foundation, Architecture & Initial UI.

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

## Implemented Scope (Phase 1)

- **Database:** `profiles`, `shops`, `shop_applications`, `admin_audit_logs`, `shop_pricing`, and RLS policies.
- **API (`/api/v1`):** `GET /health`, `GET /auth/me`, `GET /shops/me`, `GET /admin/overview`.
- **Frontend:** Public landing page (`/`), Sign-in (`/login`), Forgot password (`/forgot-password`), protected Shop Owner shell (`/owner/*`), and protected Platform Admin shell (`/admin/*`).
- **Deferred to later phases:** Shop registration & approval workflows, pricing CRUD, customer QR ordering, document uploads, payments, and desktop printing agent.
