# AnexTicket — AnexGATE / AnexSECURE Unified Product Support Platform

Enterprise multi-product support & all-India field operations platform covering **CCTV, Routers, Firewalls, and OT Shield** under **AnexGATE / AnexSECURE**.

- **Authoritative Flow Spec (v4.0):** [`docs/ANEXTICKET_V4_FLOW_SPEC.md`](./docs/ANEXTICKET_V4_FLOW_SPEC.md) — **Admin-first triage & partner allocation** with strict customer white-labeling (customers never see intermediate Partner/Vendor companies).
- **Design Pack Archive:** [`CCTV_Platform_Project_Pack/`](./CCTV_Platform_Project_Pack/) (v3.1 + v4.0 amendment notices).

## Repository Layout

```text
AnexTicket/
├── apps/
│   ├── api/            # NestJS 11 REST API (/api/v1), Swagger (/api/docs), Prisma, Auth, RBAC, RLS
│   ├── admin-web/      # Next.js 15 isolated Admin Console (port 3001, Obsidian 60-30-10 UI)
│   └── portal-web/     # Next.js 15 Landing + Customer/Partner/Engineer Portal (port 3000)
├── services/
│   └── data-service/   # Internal Python FastAPI data, OCR, ETL & AI service (port 8000)
├── packages/
│   ├── shared/         # Shared TS enums, Zod schemas, RBAC matrix, API envelopes, brand tokens
│   ├── api-client/     # Shared single-flight HTTP client, queryKeys, OpenAPI 3.1 & Orval TanStack Query hooks
│   └── config/         # Shared TSConfig presets
├── infra/docker/       # Local & production-compatible Docker Compose definitions
└── .github/workflows/  # CI pipeline (secret scan, lint, typecheck, tests, build, Trivy)
```

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and review values (never commit `.env`).
2. Start local infrastructure (PostgreSQL 17 + PostGIS 3.5, Valkey 8, Mailpit; add `--profile s3` via `pnpm infra:up:s3` when you need LocalStack S3 in Phase 2+):
   ```bash
   pnpm infra:up
   ```
3. Install dependencies, generate Prisma client, apply migrations, and seed demo data:
   ```bash
   pnpm install
   pnpm db:generate
   pnpm db:migrate:deploy
   pnpm db:seed
   ```
4. Regenerate OpenAPI + typed Orval TanStack Query hooks (after API contract changes):
   ```bash
   pnpm api-client:generate
   ```
5. Run apps (no `--filter` needed):
   - **All TypeScript apps together:** `pnpm run dev`
   - **Individual apps:**
     - API + Swagger (`:4000`): `pnpm run dev:api` → `http://localhost:4000/api/docs`
     - Portal Web (`:3000`): `pnpm run dev:portal` → `http://localhost:3000`
     - Admin Web (`:3001`): `pnpm run dev:admin` → `http://localhost:3001`
     - Python Data Service (`:8000`): `pnpm run dev:data` → `http://127.0.0.1:8000/health/live`
6. Run tests and verify builds:
   ```bash
   pnpm test
   pnpm test:e2e
   pnpm build
   ```

## Local Demo Accounts (non-production seed only)

- **Password for seeded password accounts:** `AnexTicket@2027!`
- **Admin TOTP secret (local dev only):** `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`
- **Admin accounts:** `admin@anexticket.local` (Super Admin), `verify@anexticket.local` (Verification Officer), `support@anexticket.local` (Support Agent)
- **Partner accounts:** `partner@anexticket.local`, `partner2@anexticket.local`
- **Customer OTP phone:** `+919000000030` (OTP logged to API console & Mailpit `http://localhost:8025`)
- **Engineer OTP phone:** `+919000000020`
