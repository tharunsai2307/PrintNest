# QuickXerox Production Deployment Guide

## 1. Supabase Setup & Migration Order

Apply SQL migrations sequentially (never auto-run at app startup):

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_policies.sql`
3. `supabase/migrations/0003_phase2_onboarding.sql`
4. `supabase/migrations/0004_phase2_rls_and_storage.sql`
5. `supabase/migrations/0005_phase3_ordering.sql`
6. `supabase/migrations/0006_phase3_rls_and_storage.sql`
7. `supabase/migrations/0007_phase4_operations.sql`
8. `supabase/migrations/0008_phase4_rls.sql`
9. `supabase/migrations/0009_phase5_hardening.sql`

## 2. Storage Buckets & Backup/Versioning Disclosure

- `shop-verification-docs` (private): Retains shop verification documents.
- `customer-temp-docs` (private): Temporary customer print files.
- **Zero-Persistent-Document Policy:** The background `DocumentCleanupWorker` deletes `customer-temp-docs` objects after orders reach `COMPLETED`, `CANCELLED`, or `EXPIRED` (and expires unattached uploads/abandoned orders).
- **Provider-Level Copies:** If your Supabase/S3 storage project has point-in-time backups or bucket versioning enabled at the infrastructure level, provider-managed snapshots may retain deleted object bytes until their snapshot retention window expires. Disable object versioning on `customer-temp-docs` and align backup retention with your compliance policy.

## 3. Environment Variables & Production Checks

- `NODE_ENV=production` requires:
  - Explicit `CORS_ORIGIN` (wildcards `*` are rejected at startup).
  - `PAYMENT_ENCRYPTION_KEY` (32+ characters).
  - HTTPS `PUBLIC_APP_URL` and `VITE_API_BASE_URL`.
- **Razorpay (Optional):** Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`, and configure Razorpay webhook URL to `https://<api-domain>/api/v1/webhooks/razorpay` for `payment.captured` and `payment.failed`. Leave unset to keep online payments disabled.

## 4. Backend, Frontend & Worker Deployment

- **Docker Compose:** `docker compose up -d --build` (runs Redis, Fastify API + Cleanup Worker, and Nginx-served React frontend).
- **Kubernetes:** Apply `infra/k8s/quickxerox.yaml` after creating `quickxerox-api-secrets`.

## 5. Windows Desktop Print Agent Installation

On each shop's Windows PC (with .NET 8 Desktop Runtime / SDK):

```powershell
cd apps/print-agent
dotnet restore
dotnet build -c Release
dotnet run -c Release -- --configure
dotnet run -c Release
```

Always use `https://` for the API URL in production so WebSocket connections automatically upgrade to `wss://`.
