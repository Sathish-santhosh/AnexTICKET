# AnexTicket — AnexGATE / AnexSECURE Unified Product Support Platform

Enterprise multi-product support & all-India field operations platform covering **CCTV, Intrusion Alarm (IAS), Access Control & Time Attendance (ACS), and Fire Alarm (AFAS)** under **AnexGATE / AnexSECURE**.

- **Authoritative Flow Spec (v4.0):** [`docs/ANEXTICKET_V4_FLOW_SPEC.md`](./docs/ANEXTICKET_V4_FLOW_SPEC.md) — **Admin-first triage & partner allocation** with strict customer white-labeling (customers never see intermediate Partner/Vendor companies).
- **Design Pack Archive:** [`CCTV_Platform_Project_Pack/`](./CCTV_Platform_Project_Pack/) (v3.1 + v4.0 amendment notices).

## Portal Architecture (Role-Split)

| App | Local URL | Audience | Behavior |
|---|---|---|---|
| **`apps/portal-web`** | `http://localhost:3000` | Customers & Field Engineers (single unified login) | Strict AnexGATE / AnexSECURE white-label — no Partner/Vendor or separate Engineer tab exposed. Backend routes signed-in users automatically by `userType` (`CUSTOMER` / `ENGINEER`). Public overview preserved at `/welcome`. |
| **`apps/admin-web`** | `http://localhost:3001` | AnexSECURE Admins & Service Partners | Single Operations Portal with role-aware navigation: `ADMIN` → `/`, `/partners`, `/users`, `/audit`, `/settings`; `PARTNER_USER` → `/partner` only. |
| **`apps/api`** | `http://localhost:4000` | REST API (`/api/v1`) & Swagger (`/api/docs`) | NestJS 11 modular monolith, Prisma, PostgreSQL 17 + PostGIS 3.5, Valkey 8, ES256 JWT + opaque refresh rotation, RBAC, CASL, PostgreSQL RLS, append-only SHA-256 hash-chained `audit_logs`. |
| **`services/data-service`** | `http://127.0.0.1:8000` | Internal Python FastAPI service | Data, OCR, ETL & AI scaffold (internal JWT protected). |

## Repository Layout

```text
AnexTicket/
├── apps/
│   ├── api/            # NestJS 11 REST API (/api/v1), Swagger (/api/docs), Prisma, Auth, Partners, RBAC, RLS
│   ├── admin-web/      # Next.js 15 Operations Portal (Admin + Partner, port 3001)
│   └── portal-web/     # Next.js 15 Support & Field Portal (Customer + Engineer, port 3000)
├── services/
│   └── data-service/   # Internal Python FastAPI data, OCR, ETL & AI service (port 8000)
├── packages/
│   ├── shared/         # Shared TS enums (23 Indian languages), 245-country dial codes, Zod schemas, RBAC matrix, brand tokens
│   ├── api-client/     # Shared single-flight HTTP client, queryKeys, OpenAPI 3.1 & Orval TanStack Query hooks
│   └── config/         # Shared TSConfig presets
├── infra/docker/       # Local & production-compatible Docker Compose definitions
└── .github/workflows/  # CI pipeline (secret scan, lint, typecheck, tests, build, Trivy)
```

## Phase 1 Highlights

- **Soft Enterprise Light Theme (60-30-10):** Layered cool-pearl palette (`#EDF1F7`, `#E8EDF5`, `#FAFBFE`) with Royal Navy (`#0A0A6C`), Royal Blue, Teal (`#439495`), Coral (`#E96B56`), Green, and Red accents, plus Lenis smooth scrolling.
- **Auth & Security Flows:**
  - **Login-as-index:** Unauthenticated `/` serves the login screen directly on both `:3000` and `:3001`; authenticated users are redirected away from `/login` (with BFCache `pageshow` protection and origin-isolated UI session hint).
  - **Two-step Back guard (`useRootBackGuard`):** On `/dashboard`, `/partner`, and `/login`, the 1st Back click resets the URL to `/` while keeping the current view; the 2nd Back exits normally.
  - **Unified `portal-web` sign-in (`Mobile OTP` | `Email`):** `Forgot password?` appears strictly on the `Email` tab. Mobile OTP includes a 30s resend cooldown and `one-time-code` autofill.
  - **Admin TOTP 2FA:** Mandatory two-step verification with 100% locally generated in-browser QR codes (`admin@anexticket.local` seeds with `mfaEnabled: false` for first-login QR scan).
  - **Anti-enumeration Password Reset:** Generic response, HMAC-hashed 6-digit code in Valkey (10 min TTL), max 5 attempts, and atomic `sessionEpoch` increment + session revocation on reset.
- **Full Onboarding & Partner Approval Gate:**
  - **Customer Self-Registration (`customer_profiles`):** Individual/Business toggle (conditional Company Name & optional GSTIN), OTP-verified mobile, optional email/password, full primary service address & pincode, preferred language (**English + all 22 Eighth Schedule Indian languages**), and DPDP Act 2023 consent.
  - **Partner Self-Registration:** Full organization details, entity type, contact, GSTIN/PAN, office address, product categories (`CCTV`, `IAS`, `ACS`, `AFAS`), radius (`10/25/50 km`), and team size. Saved as **`PENDING_REVIEW`** with **no session issued**; login is blocked (`403 PARTNER_PENDING_APPROVAL`) until Admin approves.
  - **Admin Partner Console (`/partners`):** Filter by status (`ALL`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`), approve with Tier & capacity, reject with reason (revoking active sessions), or **create a Partner directly (auto-approved immediately)**.
- **Phone Input & OTP Delivery:**
  - Reusable `PhoneInput` with **245 countries** (`India +91` default), offline SVG flags (`country-flag-icons`), searchable/scrollable dropdown (`data-lenis-prevent`), and E.164 validation.
  - **MSG91 OTP API v5** provider ready (`OTP_PROVIDER=msg91`). In local dev (`OTP_PROVIDER=console` + `DEV_EXPOSE_OTP_PREVIEW=true`), phone OTP is displayed in a non-blocking **top-right toast** with one-click Copy (production always disables preview OTPs via `NODE_ENV !== 'production'`).
- **UX Polish:**
  - Scoped dynamic-only shimmer skeletons (sidebars, headers, and static chrome never skeletonize; login never shows dashboard skeletons).
  - `280ms` debounced search inputs (`pincode`, `audit` filter) and two-step inline user suspend confirmation.
  - Branded `error.tsx` and animated domain-themed `404` pages (panning CCTV/router on `portal-web`, 500 km radar sweep on `admin-web`).

## Phase 3 Highlights — Customer & Requests

Full reference: [`docs/PHASE3_CUSTOMER_REQUESTS.md`](./docs/PHASE3_CUSTOMER_REQUESTS.md).

- **Customer self-service:** profile, service sites (map pin, PostGIS point, site contacts, one default site) and registered devices under `/api/v1/customers/me`.
- **Service requests:** `POST /api/v1/tickets` with `Idempotency-Key` support, ticket number `AS-<year>-<6 digits>`, priority from the issue type raised by the customer's answers, preferred date (today to +30 days, IST) and slot, rate card acceptance with a price snapshot, and up to 5 photos (JPEG/PNG/WebP, 10 MB, scanned before use).
- **Admin-first triage (v4):** every request moves `CREATED → ADMIN_TRIAGE` and appears in the admin queue (`/api/v1/admin/tickets`, CRITICAL first, then oldest first).
- **White-label:** customer ticket APIs never return partner identity; e2e tests assert it.
- **Rate card:** `GET/PUT /api/v1/admin/rate-card`, amounts in paise, audited. Seeded starter prices still need business confirmation.
- **Live updates:** socket.io namespace `/realtime` (same access token as REST), fanned out over Valkey pub/sub. Events carry what changed; clients refetch details.
- **Notifications:** transactional outbox → relay → email (Mailpit in dev) and SMS (skipped until DLT approval). One delivery per event, user and channel.

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` (and `apps/api/.env`) and review values (never commit `.env`).
2. Start local infrastructure (PostgreSQL 17 + PostGIS 3.5 on `:5434`, Valkey 8 on `:6380`, Mailpit on `:1025/:8025`; add S3 via `pnpm infra:up:s3` in Phase 2+):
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
6. Run tests and verify builds. E2E runs against a separate `anexticket_test` database and Valkey DB 1, so dev data is never touched; create and seed it once (and again after new migrations):
   ```bash
   pnpm test
   pnpm test:e2e:setup
   pnpm test:e2e
   pnpm build
   ```
   Photo uploads need the S3 buckets in LocalStack (`pnpm infra:up:s3`). The bucket init script must keep LF line endings (enforced by `.gitattributes`).

## Enabling Live MSG91 SMS OTP (After DLT Approval)

Once Principal Entity (PE ID), approved 6-letter Sender ID (Header), PE-TM chain binding with MSG91, and approved OTP template (`##OTP##`) are ready, set these values in `.env` and `apps/api/.env` and restart the API:

```env
OTP_PROVIDER=msg91
DEV_EXPOSE_OTP_PREVIEW=false
MSG91_BASE_URL=https://control.msg91.com/api/v5
MSG91_AUTH_KEY=<your_msg91_authkey>
MSG91_SENDER_ID=<approved_sender_id>
MSG91_TEMPLATE_ID_OTP=<msg91_otp_template_id>
MSG91_TEMPLATE_ID_RESET=<optional_reset_template_id>
MSG91_OTP_EXPIRY_MINUTES=5
```

## Local Demo Accounts (non-production seed only)

- **Password for seeded password accounts:** `AnexTicket@2027!`
- **Admin TOTP secret (pre-enrolled dev accounts):** `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`
- **Operations Portal (`http://localhost:3001`):**
  - Admin (first-login QR setup): `admin@anexticket.local` (Super Admin)
  - Pre-enrolled admins: `verify@anexticket.local` (Verification Officer), `support@anexticket.local` (Support Agent), `ops@anexticket.local` (Operations Manager — triage queue and cancel)
  - Approved partners (`Service Partner` tab): `partner@anexticket.local`, `partner2@anexticket.local`
- **Support & Field Portal (`http://localhost:3000`):**
  - Customer OTP phone: `+919000000030`
  - Engineer OTP phone: `+919000000020`
  - Mailpit inbox (dev reset codes & email mirror): `http://localhost:8025`
