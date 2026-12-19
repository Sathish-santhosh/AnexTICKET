# AnexTicket (AnexGATE / AnexSECURE) — Technical System Design

> **v4.0 Amendment (19 Dec 2026 — Authoritative Override):** See [`../docs/ANEXTICKET_V4_FLOW_SPEC.md`](../docs/ANEXTICKET_V4_FLOW_SPEC.md).
> - Ticket state machine updated to **Admin-First Triage & Allocation**: `CREATED → ADMIN_TRIAGE → ALLOCATED → ENGINEER_ASSIGNED → ON_THE_WAY → REACHED → IN_PROGRESS → ON_HOLD → PENDING_CONFIRMATION → COMPLETED → CLOSED` (`+ REOPENED`, `CANCELLED`).
> - Multi-product categories seeded: `CCTV`, `ROUTER`, `FIREWALL`, `OT_SHIELD` (with `ANEXGATE`, `ANEXSECURE`, `OT_SHIELD` OEM brands).
> - Permission `ticket:allocate_partner` added for `SUPER_ADMIN` and `OPERATIONS_MANAGER`.
> - Web UI stack upgraded with **TanStack Query v5 + Orval OpenAPI codegen + Zustand + React Hook Form/Zod + Lenis smooth scrolling**.

# CCTV Service Partner Network Platform
## Technical System Design — HLD + LLD · Version 3.1

| | |
|---|---|
| **Document** | 02 of 5 — Technical System Design |
| **Version / date** | 3.1 · 17 December 2026 (v3.1 = review round 2 fixes, see document 05 §6) |
| **Audience** | Engineering team, architects, technical reviewers, QA, DevOps |
| **Status** | Baseline for implementation, subject to the decisions in document 01, Section 13 |
| **Replaces** | `CCTV Vendor Network Platform - Project Plan, HLD & LLD`, `CCTV_Vendor_Network_HLD_v2`, `PROJECT_HLD_LLD` (generic template) |
| **Related** | 01 Business HLD · 03 AWS Deployment · 04 Project Plan · 05 Review Report |

---

## 1. Architecture Summary

| Decision | Choice |
|---|---|
| Architecture style | **Modular monolith** (NestJS) + one internal **Python FastAPI** service for data/document work |
| Clients | 2 **Next.js** web apps (Admin, Portal) + 2 **Flutter** mobile apps (Customer, Partner & Engineer) |
| API | REST JSON under `/api/v1`, documented with **OpenAPI 3 / Swagger**, clients generated from the spec |
| Real time | **WebSocket** via Socket.IO, scaled with a Redis adapter |
| Async work | **BullMQ** queues on Redis (Node and Python workers) + transactional **outbox** |
| Integrations | Outbound REST to providers; inbound **webhooks** with signature checks and idempotent processing |
| Database | **PostgreSQL 17 + PostGIS 3.5** (Amazon RDS), single source of truth |
| Files | **Amazon S3** private buckets, presigned upload/download URLs |
| Hosting | **AWS ap-south-1 (Mumbai)** on ECS Fargate; details in document 03 |
| Languages | **TypeScript / JavaScript** (web + API), **Dart** (mobile), **Python** (data service), **SQL** (PostgreSQL/PostGIS), **HCL** (Terraform) |

### 1.1 Design principles

1. **Server owns the rules.** Ticket state, permissions, matching and SLA logic live only in the backend. Clients never decide a status.
2. **One backend for every client.** Web and mobile call the same versioned API.
3. **Database is the source of truth.** Queues, sockets and caches are accelerators; any of them can be lost and rebuilt from PostgreSQL.
4. **Role-specific views.** Every response is shaped by a role-specific DTO; raw entities are never serialized.
5. **Idempotent everything.** Accepts, webhooks, jobs and mobile retries are safe to repeat.
6. **Configurable policy.** Dispatch waves, SLA timers, tier limits and templates live in settings, not code.
7. **Start simple, split on evidence.** Extract a module into its own service only for measured scale, reliability or ownership reasons.

---

## 2. System Context

```mermaid
flowchart TB
  CUST["Customer<br/>web + Customer App"]
  PART["Partner users<br/>web + Partner App"]
  ENG["Engineer<br/>Partner & Engineer App"]
  ADM["Admin team<br/>Admin web"]
  SYS(("CCTV Service<br/>Partner Platform"))
  CUST --> SYS
  PART --> SYS
  ENG --> SYS
  ADM --> SYS
  SYS --> SMS["MSG91<br/>SMS OTP and WhatsApp"]
  SYS --> FCM["Firebase Cloud Messaging<br/>push"]
  SYS --> SES["Amazon SES<br/>email"]
  SYS --> MAPS["Google Maps Platform<br/>geocoding, places"]
  SYS --> KYB["KYB provider<br/>GST, PAN, MCA, bank"]
  SYS --> TEXTRACT["Amazon Textract<br/>document OCR"]
  SYS -.-> PAY["Razorpay<br/>payments - phase 2"]
  SYS -.-> CALL["Exotel<br/>masked calls - phase 2"]
  SYS -.-> ENT["Enterprise customer systems<br/>outbound webhooks - phase 2"]
  SMS -- "delivery webhooks" --> SYS
  KYB -- "result webhooks" --> SYS
  SES -- "bounce webhooks via SNS" --> SYS
```

---

## 3. Container Architecture

```mermaid
flowchart TB
  subgraph CLIENTS["Clients"]
    AW["admin-web<br/>Next.js"]
    PW["portal-web<br/>Next.js - customer, partner, public pages"]
    CA["customer_app<br/>Flutter"]
    PA["partner_app<br/>Flutter - partner + engineer"]
  end

  subgraph EDGE["AWS edge"]
    CF["CloudFront + WAF"]
    ALB["Application Load Balancer"]
  end

  subgraph CORE["Application tier - ECS Fargate"]
    API["api<br/>NestJS REST + Socket.IO gateway"]
    WRK["worker<br/>NestJS BullMQ processors + outbox relay"]
    PY["data-service<br/>Python FastAPI + BullMQ Python worker"]
  end

  subgraph DATA["Data tier"]
    PG[("PostgreSQL 17 + PostGIS<br/>RDS Multi-AZ")]
    RD[("Redis / Valkey<br/>ElastiCache")]
    S3[("S3 private buckets")]
  end

  AW --> CF
  PW --> CF
  CA --> CF
  PA --> CF
  CF --> ALB
  ALB --> AW2["admin-web runtime"]
  ALB --> PW2["portal-web runtime"]
  ALB --> API
  API --> PG
  API --> RD
  API --> S3
  WRK --> PG
  WRK --> RD
  WRK --> EXT["External providers"]
  API -- "internal HTTP" --> PY
  PY --> RD
  PY --> PG
  PY --> S3
```

| Container | Language / framework | Responsibility | Scales by |
|---|---|---|---|
| `admin-web` | TypeScript, Next.js | Admin console (separate domain, stricter WAF rules) | CPU, requests |
| `portal-web` | TypeScript, Next.js | Customer portal, partner portal, public landing pages (SEO) | CPU, requests |
| `api` | TypeScript, NestJS | REST API, Swagger, auth, business modules, Socket.IO gateway, webhook intake | CPU, requests, socket count |
| `worker` | TypeScript, NestJS (same codebase, worker entrypoint) | Dispatch waves, SLA timers, notifications, outbox relay, webhook processing | Queue depth |
| `data-service` | Python, FastAPI | Document extraction, pincode ETL, heavy reports, analytics, phase 2 AI/ML | Queue depth, CPU |
| `customer_app` | Dart, Flutter | Customer mobile journey | — |
| `partner_app` | Dart, Flutter | Partner owner/manager screens and Engineer field screens (role-based) | — |

---

## 4. Technology Stack

### 4.1 Languages

| Language | Used for | Notes |
|---|---|---|
| **TypeScript** (compiled to **JavaScript**) | Next.js web apps, NestJS backend, shared types, tooling scripts | One language across web and API; strict mode on |
| **Dart 3** | Flutter mobile apps | Null-safe, sound types |
| **Python 3.12+** | FastAPI data service, ETL, reports, document intelligence, phase 2 ML | Team already builds production FastAPI services. **Proposed T-1:** defer this service to phase 2 (§20.1) |
| **SQL / PL/pgSQL** | PostgreSQL queries, PostGIS geo queries, migrations | Geo queries written as reviewed raw SQL |
| **HCL** | Terraform infrastructure as code | See document 03 |
| **YAML** | GitHub Actions pipelines, OpenAPI fragments | — |

### 4.2 Web — Next.js

| Concern | Choice | Why |
|---|---|---|
| Framework | **Next.js 16 (App Router)**, React 19 | SSR/SSG for public pages and SEO, server components, route-level code splitting |
| Language | TypeScript (strict) | Shared types with backend |
| UI | Tailwind CSS + shadcn/ui (Radix primitives); TanStack Table for admin grids | Accessible, consistent, themeable |
| Server state | TanStack Query (hooks generated by **Orval** from OpenAPI) | Caching, retries, invalidation on socket events |
| Client state | Zustand (small, local UI state only) | Minimal |
| Forms and validation | React Hook Form + Zod (schemas shared from `packages/shared`) | Same validation rules as API |
| Charts | Apache ECharts | Rich charts, India map, heatmaps; team already uses it |
| Maps | Google Maps JavaScript API (Places autocomplete, drawing for coverage) | Best Indian address data; MapLibre + OSM tiles as lower-cost option |
| Real time | `socket.io-client` | Live request feed, status, dashboard counters |
| i18n | `next-intl` | English, Tamil, Hindi |
| Auth | httpOnly Secure SameSite cookies (refresh), in-memory access token, Next.js middleware route guards | No tokens in localStorage |
| Testing | Vitest + Testing Library, Playwright E2E | — |
| Build output | `output: 'standalone'` Docker image | Runs on ECS Fargate |

**Why two web apps:** `admin-web` runs on a separate domain with stricter WAF rules (optional IP allow-list, mandatory 2FA/SSO), smaller attack surface and independent deployment. `portal-web` serves customers, partners and public pages.

### 4.3 Backend — NestJS

| Concern | Choice | Why |
|---|---|---|
| Runtime | **Node.js 24 LTS** | Long-term support |
| Framework | **NestJS 11** | Modules, DI, guards, interceptors, first-class WebSocket and OpenAPI support |
| API docs | **@nestjs/swagger** → OpenAPI 3.1 at `/api/docs` (Swagger UI) and `/api/docs-json` | Contract for web and mobile code generation |
| Validation | class-validator / class-transformer DTOs (Zod for shared enums) | Every input validated server-side |
| ORM | **Prisma** for CRUD and migrations; **raw SQL** (`$queryRaw`, typed) for PostGIS queries | Type-safe access; PostGIS types not native to Prisma, so geo SQL is explicit and reviewed |
| Authorization | Guards + **CASL** policies (role + ownership + organisation scope) | RBAC plus record-level checks |
| Real time | `@nestjs/websockets` + Socket.IO + `@socket.io/redis-adapter` | Multi-instance fan-out |
| Queues | **BullMQ** (`@nestjs/bullmq`) | Delayed jobs, retries, rate limits, repeatable jobs |
| Caching / locks | Redis (`ioredis`) | Rate limits, OTP throttling, short locks, live engineer location |
| Logging | Pino (JSON) with request ID and user ID, PII redaction | CloudWatch-friendly |
| Tracing / metrics | OpenTelemetry SDK → AWS Distro for OpenTelemetry → X-Ray / CloudWatch | End-to-end traces |
| Security middleware | Helmet, CORS allow-list, `@nestjs/throttler` rate limiting with **Redis storage** (in-memory default does not work across tasks) | OWASP basics |
| Testing | Jest, Supertest, **Testcontainers** (PostGIS + Redis) | Real database in integration tests |

### 4.4 Data service — Python + FastAPI

The Python service does work that Python is best at. It **never** owns ticket state or customer-facing APIs.

| Responsibility | Phase | Details |
|---|---|---|
| Financial document extraction | v1 | Amazon Textract (tables + forms) on balance sheets, P&L, ITR; parse turnover, net worth, liabilities; return values with confidence for the Verification Officer to confirm |
| Pincode and geo ETL | v1 | Monthly import of the all-India pincode directory (data.gov.in / India Post); clean, de-duplicate, geocode missing points; writes a staging table `geo_staging.pincodes`, which the NestJS `geo` module (owner of `geo.pincodes`) validates and swaps in |
| Heavy reports and exports | v1 | Large Excel/CSV/PDF exports with pandas, openpyxl, WeasyPrint → S3 → presigned link |
| Analytics jobs | v1 | Nightly partner scorecards, coverage-gap and demand heatmap aggregates |
| AI issue triage | Phase 2 | Classify issue type and priority from description/photos (LLM or classifier) |
| Fraud signals | Phase 2 | Duplicate/reused photo detection (perceptual hash), GPS anomalies |
| ETA and ranking models | Phase 2 | Learn arrival time and acceptance likelihood to improve dispatch ranking |

| Concern | Choice |
|---|---|
| Framework | FastAPI + Uvicorn (Gunicorn workers), Pydantic v2 |
| Data access | SQLAlchemy 2 + psycopg 3; **read replica** for analytics; write access only to its own schemas (`geo_staging`, `analytics`, `docintel`); replica access through a read-only role limited to non-sensitive views (no KYB payloads, no financial fields) |
| Jobs | **BullMQ for Python** worker consuming `py.*` queues on the same Redis |
| AWS | boto3 (S3, Textract) with task IAM role |
| Quality | pytest, Ruff, mypy |
| Exposure | Internal only (ECS Service Connect / internal ALB); service-to-service JWT; no public route |

### 4.5 Mobile — Flutter

| Concern | Choice | Why |
|---|---|---|
| Framework | **Flutter 3 (stable), Dart 3** — exact version pinned in `.fvmrc` (FVM) and upgraded once per quarter | One codebase for Android and iOS; reproducible builds |
| Apps | `customer_app`, `partner_app` (role-based: Partner Owner/Manager vs Engineer) | Clear UX, separate store listings |
| State | Riverpod | Testable, compile-safe |
| Networking | Dio + **API client generated from OpenAPI** (`openapi-generator`, `dart-dio`) | Same contract as web |
| Routing | go_router (role-based redirects) | Deep links from notifications |
| Models | freezed + json_serializable | Immutable models |
| Offline | **drift** (SQLite) local outbox + cache | Engineer updates queued when offline |
| Push | firebase_messaging + flutter_local_notifications | Background and foreground alerts |
| Maps and location | google_maps_flutter, geolocator (foreground location only, during active job) | Navigation, arrival check |
| Media | image_picker / camera, flutter_image_compress, background upload to S3 presigned URLs | Small uploads on mobile data |
| Real time | socket_io_client | Live offers and status |
| Security | flutter_secure_storage (Keychain/Keystore), certificate pinning (optional), root/jailbreak warning | Token safety |
| i18n | flutter_localizations + ARB files (en, ta, hi) | Multi-language |
| Crash and analytics | Firebase Crashlytics, Firebase Analytics (consented) | Stability monitoring |
| Build flavours | dev, staging, prod | Separate API endpoints and Firebase projects |
| Targets | Android 7.0+ (API 24), iOS 15+ | Covers almost all active devices |
| Monorepo tooling | Melos (shared `core_ui`, `api_client` packages) | Shared code between both apps |

### 4.6 Data, storage and infrastructure

| Component | Choice | Purpose |
|---|---|---|
| Primary database | **PostgreSQL 17 + PostGIS 3.5** on Amazon RDS (Multi-AZ) | Transactions, geo coverage, reporting |
| Cache / queue backend | **ElastiCache for Valkey 8** (proposed T-2; same major version as local dev), `maxmemory-policy noeviction` (required by BullMQ) | Queues, rate limits, socket adapter, live location |
| Object storage | **Amazon S3** (SSE-KMS, versioning, lifecycle to Glacier) | Documents, job photos/videos, exports |
| CDN / edge | CloudFront + AWS WAF | TLS, caching, DDoS and bot protection |
| Email | Amazon SES (DKIM, SPF, DMARC) | Transactional email |
| Secrets | AWS Secrets Manager + KMS | No secrets in code or images |
| IaC | Terraform | Repeatable environments |
| CI/CD | GitHub Actions (OIDC to AWS), Amazon ECR | Build, test, scan, deploy |

### 4.7 Third-party services

| Service | Provider (recommended) | Alternative | Used for |
|---|---|---|---|
| SMS OTP and alerts | MSG91 (DLT-compliant) | Twilio, Gupshup | OTP, escalation SMS |
| WhatsApp | MSG91 WhatsApp / Meta Cloud API | Gupshup | Template alerts |
| Push | Firebase Cloud Messaging | — | Mobile push (Android + iOS via APNs) |
| Maps / geocoding | Google Maps Platform | Amazon Location Service, MapLibre + Nominatim | Address autocomplete, geocoding, maps |
| KYB verification | One aggregator: Signzy, IDfy, Surepass or Karza (select by price and API quality) | — | GST, PAN, MCA, Udyam, bank-account check |
| Credit bureau (optional) | CRIF High Mark / Experian / CIBIL Commercial via aggregator | — | Consent-based credit report |
| Document OCR | Amazon Textract | Google Document AI | Financial document figures |
| Payments (phase 2) | Razorpay (Route for partner payouts) | Cashfree, PayU | Customer payments, partner settlements |
| Masked calling (phase 2) | Exotel | Knowlarity, Twilio | Privacy-preserving calls |
| E-sign (optional) | Leegality / Digio | Zoho Sign | Partner agreement |
| Error monitoring (optional) | Sentry | CloudWatch only | Web/API error grouping |

---

## 5. Backend Module Design (NestJS modular monolith)

| Module | Responsibility | Main tables owned | Key events emitted |
|---|---|---|---|
| `auth` | Login, OTP, tokens, sessions, 2FA, SSO | `sessions`, `otp_requests`, `login_attempts` | `user.logged_in` |
| `users` | Users, roles, permissions, admin users | `users`, `roles`, `user_roles`, `permissions` | `user.created` |
| `customers` | Customer profile, sites, site contacts, consent | `customers`, `customer_sites`, `site_contacts`, `consents` | `customer.registered` |
| `devices` | CCTV/DVR/NVR records | `devices`, `device_types`, `brands` | — |
| `partners` | Partner organisation, users, documents, lifecycle, services | `partners`, `partner_users`, `partner_documents`, `partner_services`, `partner_status_history` | `partner.submitted`, `partner.approved`, `partner.suspended` |
| `verification` | KYB checks, financials, tiers, consent records | `partner_financials`, `verification_checks`, `partner_tiers` | `verification.completed`, `tier.assigned` |
| `engineers` | Engineer profiles, ID verification, skills, availability | `engineers`, `engineer_documents`, `engineer_skills` | `engineer.verified` |
| `geo` | Pincode lookup, geocoding, coverage geometry | `geo.pincodes`, `partner_coverage` | `coverage.changed` |
| `tickets` | Ticket CRUD, state machine, timeline, visits, attachments, OTP, ratings | `tickets`, `ticket_events`, `ticket_visits`, `ticket_attachments`, `ticket_parts`, `ticket_otps`, `ticket_ratings`, `ticket_comments` | `ticket.created`, `ticket.status_changed` |
| `dispatch` | Eligibility, ranking, waves, offers, accept/reject, release, manual assign | `ticket_dispatches`, `ticket_assignments` | `offer.created`, `offer.expired`, `ticket.accepted` |
| `sla` | SLA policies, business calendar, due times, reminders, escalation | `sla_policies`, `holiday_calendar`, `ticket_sla_timers`, `ticket_sla_alerts` | `sla.reminder`, `sla.escalated` |
| `notifications` | Templates, channel routing, delivery tracking, device tokens | `notification_templates`, `notifications`, `notification_deliveries`, `device_tokens` | — |
| `realtime` | Socket.IO gateway, rooms, presence | — (Redis only) | — |
| `files` | Presigned URLs, file metadata, malware-scan status | `file_objects` | `file.scanned` |
| `webhooks` | Inbound webhook intake and verification; outbound subscriptions (phase 2) | `webhook_events`, `webhook_subscriptions`, `webhook_deliveries` | — |
| `reports` | Dashboards, aggregates, report jobs | `report_jobs`, materialized views | — |
| `audit` | Append-only audit log of privileged actions and sensitive reads | `audit_logs` | — |
| `settings` | Master data and policy configuration | `service_categories`, `issue_types`, `dispatch_policies`, `app_settings` | `settings.changed` |
| `outbox` | Transactional outbox and relay | `outbox_events` | (relays all) |

**Module rules:** modules talk through exported services and domain events only; no module reads another module's tables directly. Cross-module consistency uses the outbox (Section 6.5).

---

## 6. Communication Patterns

### 6.1 REST API and Swagger / OpenAPI

| Convention | Rule |
|---|---|
| Base path | `/api/v1` (breaking changes → `/api/v2`; old version supported 6 months for mobile apps; deprecated endpoints return `Deprecation` and `Sunset` headers) |
| Format | JSON, UTF-8, ISO-8601 timestamps in UTC with offset, money in paise (integer); all DB time columns are `timestamptz` |
| Auth | `Authorization: Bearer <access token>` |
| Pagination | Cursor-based for feeds (`cursor`, `limit`), page-based for admin tables (`page`, `limit`, `sort`) |
| Filtering | `?status=SEARCHING&state=TN&from=2027-01-01T00:00:00+05:30` — date-only values are interpreted as **IST day boundaries** so reports match the business day |
| Idempotency | `Idempotency-Key` header required on every state-changing call (create, accept, status, hold, parts, complete). Keys stored in `idempotency_keys` scoped per user with a request fingerprint, kept **7 days** (longer than any offline period); a concurrent duplicate waits on a row lock and returns the first response |
| Concurrency | `version` field (optimistic locking) on tickets and settings; `409 Conflict` on mismatch |
| Errors | `{ "success": false, "error": { "code": "TICKET_INVALID_TRANSITION", "message": "...", "details": [] }, "requestId": "..." }` |
| Success | `{ "success": true, "data": { ... }, "meta": { ... } }` |
| Rate limits | Per user and per IP; `429` with `Retry-After` |
| Docs | Swagger UI at `/api/docs` — enabled in dev/staging; in production only behind admin auth or disabled |
| Codegen | CI exports `openapi.json` → **Orval** (TypeScript + TanStack Query hooks) and **openapi-generator dart-dio** (Flutter). A breaking spec change fails the build (`oasdiff`). |
| Minimum app version | `GET /api/v1/app/config` returns minimum supported app versions; apps force-update below it |

### 6.2 WebSocket (Socket.IO)

| Item | Design |
|---|---|
| Endpoint | `wss://api.<domain>/socket.io` (same origin as API through CloudFront → ALB) |
| Auth | Access token in handshake `auth`; verified on connect; socket disconnected when token expires (client reconnects with new token) |
| Transport | WebSocket only (no long-polling) → no sticky sessions needed; ALB idle timeout 120 s; ping every 25 s |
| Scaling | `@socket.io/redis-adapter` on ElastiCache so any API task can emit to any room (use the **sharded** adapter if ElastiCache runs in cluster mode) |
| Rooms | `user:{userId}`, `partner:{partnerId}`, `ticket:{ticketId}`, `engineer:{engineerId}`, `admin:ops` |
| Room join rule | Server checks permission before joining `ticket:*` (participant only). On reassignment, release or suspension the server calls `socketsLeave` / `disconnectSockets` for the affected user, so access ends immediately, not at the next reconnect |
| Fallback | Clients that cannot open a WebSocket (blocked networks) fall back to REST polling every 30 s |
| Delivery guarantee | Best effort. Every event carries `ticketId` + `version`; on reconnect the client refetches state through REST |

| Event | Sent to | When |
|---|---|---|
| `offer.created` | `partner:{id}` | Partner receives a dispatch offer (with countdown) |
| `offer.closed` | `partner:{id}` | Offer accepted by someone else, expired or cancelled |
| `ticket.status_changed` | `ticket:{id}`, `partner:{id}`, `admin:ops` | Any valid transition |
| `ticket.assigned` | `engineer:{id}` | Engineer receives a job |
| `engineer.location` | `ticket:{id}` (customer) | During On the Way only; throttled to every 30 s |
| `sla.reminder` / `sla.escalated` | `partner:{id}`, `admin:ops` | SLA thresholds |
| `notification.created` | `user:{id}` | In-app notification bell |
| `dashboard.counters` | `admin:ops` | Every 15 s while admins are connected — emitted by one repeatable BullMQ job in `worker` (not by every API task) |

### 6.3 Webhooks

**Inbound (other services calling us):**

| Endpoint | Provider | Purpose | Verification |
|---|---|---|---|
| `POST /api/v1/webhooks/sms` | MSG91 | SMS delivery reports | Shared secret/token + IP allow-list |
| `POST /api/v1/webhooks/whatsapp` | MSG91 / Meta | Message status | Signature header (HMAC) |
| `POST /api/v1/webhooks/ses` | Amazon SES via SNS | Bounces, complaints | SNS message signature validation |
| `POST /api/v1/webhooks/kyb/{provider}` | KYB aggregator | Async verification results | Provider HMAC signature |
| `POST /api/v1/webhooks/payments` | Razorpay (phase 2) | Payment and payout events | `X-Razorpay-Signature` HMAC |
| `POST /api/v1/webhooks/calls` | Exotel (phase 2) | Call status | Token + IP allow-list |

Processing pattern (every provider):

```mermaid
sequenceDiagram
  participant P as Provider
  participant API as api - webhook controller
  participant DB as PostgreSQL
  participant Q as BullMQ
  participant W as worker
  P->>API: POST webhook with signature
  API->>API: Verify signature on raw body, timestamp window where provider sends one
  API->>DB: one transaction - INSERT webhook_events unique provider and event id, plus outbox row
  alt Duplicate event id
    API-->>P: 200 OK - already received
  else New event
    API-->>P: 200 OK within 2 seconds
    W->>DB: outbox relay picks the row
    W->>Q: enqueue webhook.process with jobId = event id
    Q->>W: process job
    W->>DB: apply change idempotently and mark processed
  end
```

Rules (v3.1):

- The event row and its outbox row are written in **one transaction**, so an event can never be stored but not processed. A sweeper re-queues `webhook_events` still `RECEIVED` after 10 minutes.
- Uniqueness is on `(provider, provider_event_id)`; providers without an event ID use a SHA-256 of the raw body.
- The HMAC is computed on the **raw request body** (the controller keeps the raw buffer before JSON parsing).
- The 5-minute timestamp check applies only to providers that sign a timestamp (SNS, Meta); for others (for example MSG91, Razorpay) replay protection relies on the unique event ID.

**Outbound (phase 2 — we call enterprise customers' systems):**

- Admin registers a subscription: URL, events, secret.
- Events: `ticket.created`, `ticket.accepted`, `ticket.engineer_assigned`, `ticket.status_changed`, `ticket.completed`, `ticket.closed`.
- Headers: `X-CCTV-Event`, `X-CCTV-Event-Id`, `X-CCTV-Timestamp`, `X-CCTV-Signature: v1=HMAC_SHA256(secret, timestamp + "." + body)`.
- Retries with exponential back-off: 1 min, 5 min, 15 min, 1 h, 3 h, 6 h, 12 h, 24 h, then marked failed and Admin alerted.
- Every attempt is logged in `webhook_deliveries`; payloads never include Partner identity, matching the customer privacy rule.
- Secrets can be rotated with an overlap period (two active secrets, both signatures sent).
- **SSRF guard:** subscriber URLs must be HTTPS, resolve to public IPs (private, loopback and link-local ranges such as 169.254.169.254 blocked at send time), no redirects followed.

### 6.4 Background jobs (BullMQ)

| Queue | Producer | Consumer | Job examples | Retry policy |
|---|---|---|---|---|
| `dispatch` | tickets, dispatch | worker | `dispatch.start`, `dispatch.wave_expire` (delayed) | 5 × exponential |
| `sla` | sla | worker | `sla.check` (delayed), `sla.sweeper` (repeat every 5 min) | 3 × |
| `notify` | notifications | worker | `notify.push`, `notify.sms`, `notify.email`, `notify.whatsapp` | 5 × exponential, then dead-letter |
| `webhook-in` | webhooks | worker | `webhook.process` | 8 × exponential |
| `webhook-out` | outbox (phase 2) | worker | `webhook.deliver` | Schedule in 6.3 |
| `files` | files | worker | `file.scan_result`, `file.thumbnail` | 3 × |
| `py.docintel` | verification | data-service | `doc.extract_financials` | 3 × |
| `py.reports` | reports | data-service | `report.generate` | 2 × |
| `py.etl` | scheduler | data-service | `pincode.sync` (monthly), `scorecard.nightly` | 2 × |

**Every job is idempotent:** it re-reads current state from PostgreSQL and exits if the work is already done (for example an SLA reminder for a ticket that has since moved on is marked `SKIPPED`).

**Deterministic job IDs (v3.1):** jobs use a stable `jobId` so a retry or a second producer cannot create a duplicate — `dispatch.wave_expire` → `wave:{ticketId}:{waveNo}`, `sla.check` → `sla:{ticketId}:{stage}:{dueAtEpoch}`, relayed outbox events → the outbox row `id`. When `last_action_at` changes, the old `sla.check` job is removed. `dispatch.wave_expire` only advances a wave with a conditional update (`WHERE status = 'SEARCHING' AND current_wave = :waveNo`), so a retried job cannot advance twice or override an acceptance.

**Job payload contracts:** payloads for `py.*` queues are defined once as JSON Schema in `packages/shared/jobs/` and validated by both the Node producer and the Python consumer (contract test in CI).

### 6.5 Transactional outbox

Business changes and the events they cause are written in **one database transaction**:

1. Service updates the ticket and inserts a row in `outbox_events` (same transaction).
2. The outbox relay in `worker` polls unpublished rows (`FOR UPDATE SKIP LOCKED`, batch 100), publishes to BullMQ and Socket.IO, and marks them published.
3. If Redis or the worker is down, events wait safely in PostgreSQL. No event is lost and no notification is sent for a rolled-back change.

Details (v3.1):

| Item | Rule |
|---|---|
| Latency | The inserting transaction issues `pg_notify('outbox', id)`; the relay wakes immediately on `LISTEN` and also polls every 1 s as a safety net. This keeps the outbox inside the "< 10 s first wave" and "< 2 s socket" targets |
| Delivery | At least once. The outbox `id` is the BullMQ `jobId`, and consumers are idempotent, so a publish-then-crash duplicate is harmless |
| Ordering | Ordered per aggregate: the relay locks the oldest unpublished row per `aggregate_id`; consumers also check the ticket `version` and ignore stale events |
| Housekeeping | Published rows deleted after 7 days; table partitioned by month if volume grows |

### 6.6 NestJS ↔ Python service

- **Asynchronous (default):** NestJS enqueues `py.*` jobs; the Python BullMQ worker processes them and writes results to its own schema or S3, then calls `POST /api/v1/internal/jobs/{id}/result` on the API (service JWT).
- **Synchronous (rare):** NestJS calls FastAPI over internal HTTP (`http://data-service.internal:8000/internal/...`) with a 5-second timeout and circuit breaker.
- Python never changes ticket or partner state directly; the API applies results through normal business rules.

---

## 7. Key Sequence Flows

### 7.1 Ticket creation and dispatch

```mermaid
sequenceDiagram
  autonumber
  participant C as Customer app
  participant API as api
  participant DB as PostgreSQL
  participant Q as BullMQ
  participant W as worker
  participant P as Partners
  C->>API: POST /tickets with Idempotency-Key
  API->>DB: validate site ownership, insert ticket CREATED, outbox ticket.created
  API-->>C: 201 Created - ticket number
  W->>DB: outbox relay reads ticket.created
  W->>Q: dispatch.start
  Q->>W: dispatch.start
  W->>DB: eligibility and ranking query for wave 1
  W->>DB: insert ticket_dispatches PENDING with expires_at, status SEARCHING
  W->>P: offer.created via Socket.IO + FCM push
  W->>Q: dispatch.wave_expire delayed 10 minutes
  Note over W,P: If nobody accepts, wave 2 and wave 3 follow, then UNASSIGNED and Admin alert
```

### 7.2 Acceptance race (exactly one winner)

```mermaid
sequenceDiagram
  participant A as Partner A
  participant B as Partner B
  participant API as api
  participant DB as PostgreSQL
  A->>API: POST /partner/offers/{id}/accept
  B->>API: POST /partner/offers/{id}/accept
  API->>DB: conditional UPDATE for A - 1 row updated
  API->>DB: conditional UPDATE for B - 0 rows updated
  API-->>A: 200 Accepted - full customer details
  API-->>B: 409 OFFER_NO_LONGER_AVAILABLE
  API->>DB: close other offers, write events and outbox in same transaction
```

Atomic accept (two conditional statements in **one transaction**; v3.1 adds the partner capacity and status checks):

```sql
BEGIN;
-- 1. Reserve capacity: fails if the partner is suspended or already at its tier limit
UPDATE partners p
SET    open_ticket_count = p.open_ticket_count + 1
WHERE  p.id = :partnerId
  AND  p.status = 'ACTIVE'
  AND  p.approval_status = 'APPROVED'
  AND  p.open_ticket_count < p.max_open_tickets
RETURNING p.id;                -- 0 rows → ROLLBACK, 409 PARTNER_AT_CAPACITY / PARTNER_INACTIVE

-- 2. Win the ticket: exactly one partner can succeed
UPDATE tickets t
SET    status = 'ACCEPTED', partner_id = :partnerId,
       accepted_at = now(), version = t.version + 1
WHERE  t.id = :ticketId
  AND  t.status = 'SEARCHING'
  AND  t.partner_id IS NULL
  AND  EXISTS (
         SELECT 1 FROM ticket_dispatches d
         WHERE  d.ticket_id = t.id
           AND  d.partner_id = :partnerId
           AND  d.response = 'PENDING'
           AND  d.expires_at > now())
RETURNING t.id;                -- 0 rows → ROLLBACK (capacity reservation undone), 409 OFFER_NO_LONGER_AVAILABLE
COMMIT;
```

Zero rows from statement 2 means the offer was lost, expired or never existed (also blocks a partner from accepting a ticket that was never offered to it). Under READ COMMITTED a concurrent second accept waits on the ticket row, re-checks `status = 'SEARCHING'` and updates 0 rows. The same transaction marks the winning offer `ACCEPTED`, all other pending offers `CLOSED`, and writes `ticket_events` + `outbox_events`.

**Counter drift:** `open_ticket_count` is a denormalised counter. Every transition out of an active state decrements it in the same transaction, and a nightly job recomputes it from `tickets` and alerts on any difference.

### 7.3 Engineer completion with OTP

```mermaid
sequenceDiagram
  participant E as Engineer app
  participant API as api
  participant DB as PostgreSQL
  participant S3 as S3
  participant C as Customer
  E->>API: request presigned URLs for after photos
  API-->>E: presigned PUT URLs
  E->>S3: upload photos directly
  E->>API: POST /engineer/jobs/{id}/complete with notes, parts, photo keys
  API->>DB: status PENDING_CONFIRMATION, store HMAC of OTP with server pepper, expiry 30 minutes
  API->>C: SMS + push with completion OTP
  C-->>E: tells OTP to engineer, or confirms in app
  E->>API: POST /engineer/jobs/{id}/verify-otp
  API->>DB: compare hash, max 5 attempts, status COMPLETED, events, outbox
  API-->>E: 200 Completed
  API->>C: rating request
```

### 7.4 Partner verification with asynchronous provider result

```mermaid
sequenceDiagram
  participant P as Partner web
  participant API as api
  participant K as KYB provider
  participant Q as BullMQ
  participant PY as data-service
  participant A as Verification Officer
  P->>API: submit application with consent
  API->>K: start GST, PAN, MCA, bank checks
  API->>Q: py.docintel - extract figures from uploaded PDFs
  K-->>API: webhook with check results
  PY-->>API: extracted turnover and net worth with confidence
  API->>A: application ready for review - checks and extracted figures shown
  A->>API: approve with tier B
  API->>P: approved - email and in-app notification
```

### 7.5 SLA reminder and escalation

```mermaid
sequenceDiagram
  participant API as api
  participant Q as BullMQ
  participant W as worker
  participant DB as PostgreSQL
  participant P as Partner
  participant AD as Admin
  API->>DB: meaningful action - set last_action_at, recompute due times
  API->>Q: sla.check delayed until next threshold
  Q->>W: sla.check fires
  W->>DB: re-read ticket - still no action
  W->>P: first reminder by priority, for Normal 24 h - push, web, email
  Q->>W: sla.check at escalation threshold, for Normal 48 h
  W->>DB: still no action - set escalated flag
  W->>P: SMS or WhatsApp
  W->>AD: escalation alert on admin dashboard
  Note over W,DB: The 5-minute sla.sweeper also scans the database for overdue tickets, so a lost delayed job can never hide a delay
```

---

## 8. Matching and Dispatch Engine

### 8.1 Eligibility (all must pass)

1. Partner `approval_status = APPROVED` and `status = ACTIVE` (not suspended). Mandatory documents not expired — enforced by a daily job that sets `partners.documents_valid = false` (and alerts) when any mandatory document passes `expires_on`.
2. Partner offers the requested service category.
3. Coverage contains the site: pincode match **or** within radius **or** inside polygon (phase 2).
4. Partner has at least one verified, active engineer.
5. Partner open tickets < tier limit.
6. Partner was not already offered this ticket and did not release it.
7. Partner is not blocked for this customer (complaint history).

### 8.2 Ranking score (weights configurable)

```
score = 0.40 × distance_score       (1 − distance_km ÷ wave_max_km)
      + 0.20 × rating_score         (average rating ÷ 5, new partners start at 0.8)
      + 0.15 × acceptance_score     (accepted ÷ offered, last 90 days)
      + 0.15 × capacity_score       (1 − open_tickets ÷ tier_limit)
      + 0.10 × tier_score           (A = 1.0, B = 0.7, C = 0.4)
```

Top N (default 5) per wave receive the offer. A small rotation factor gives new partners a fair chance to build history.

### 8.3 Eligibility query (PostGIS)

v3.1 rewrite: each coverage type is its own index-friendly branch (`UNION ALL`), radius coverage is stored as a precomputed `coverage_area` (a buffered circle, so the GiST index can be used even though each partner has a different radius), and the wave-distance filter applies only to **radius** coverage — a partner that explicitly covers the site's pincode or polygon is eligible from wave 1 whatever the distance of its office.

```sql
WITH covered AS (
  -- Pincode coverage: B-tree index on (pincode) WHERE is_active
  SELECT c.partner_id, ST_Distance(p.base_location, :site) AS dist_m, 'PINCODE' AS via
  FROM   partner_coverage c JOIN partners p ON p.id = c.partner_id
  WHERE  c.is_active AND c.type = 'PINCODE' AND c.pincode = :pincode
  UNION ALL
  -- Radius coverage: GiST index on coverage_area = ST_Buffer(center, radius_km*1000)
  SELECT c.partner_id, ST_Distance(c.center, :site), 'RADIUS'
  FROM   partner_coverage c
  WHERE  c.is_active AND c.type = 'RADIUS'
    AND  ST_Intersects(c.coverage_area, :site)
    AND  ST_DWithin(c.center, :site, :waveMaxMeters)        -- wave ring applies here only
  UNION ALL
  -- Polygon coverage (phase 2): GiST index on coverage_area
  SELECT c.partner_id, ST_Distance(p.base_location, :site), 'POLYGON'
  FROM   partner_coverage c JOIN partners p ON p.id = c.partner_id
  WHERE  c.is_active AND c.type = 'POLYGON' AND ST_Covers(c.coverage_area, :site)
)
SELECT cv.partner_id, MIN(cv.dist_m) / 1000 AS distance_km
FROM   covered cv
JOIN   partners p          ON p.id = cv.partner_id
JOIN   partner_services s  ON s.partner_id = p.id AND s.service_category_id = :categoryId
WHERE  p.approval_status = 'APPROVED'
  AND  p.status = 'ACTIVE'
  AND  p.documents_valid                                    -- rule 1: no expired mandatory documents
  AND  p.open_ticket_count < p.max_open_tickets             -- re-checked at accept (7.2)
  AND  EXISTS (SELECT 1 FROM engineers e
               WHERE e.partner_id = p.id AND e.status = 'ACTIVE' AND e.verified_at IS NOT NULL)
  AND  NOT EXISTS (SELECT 1 FROM ticket_dispatches d
                   WHERE d.ticket_id = :ticketId AND d.partner_id = p.id)
  AND  NOT EXISTS (SELECT 1 FROM customer_partner_blocks b  -- rule 7
                   WHERE b.customer_id = :customerId AND b.partner_id = p.id AND b.is_active)
GROUP  BY cv.partner_id;
-- :site = ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
```

Indexes: GiST on `partner_coverage.coverage_area` and `partners.base_location`; B-tree on `partner_coverage(pincode) WHERE is_active AND type = 'PINCODE'`. `coverage_area` is maintained by the `geo` module whenever coverage changes. Verify with `EXPLAIN ANALYZE` on seeded data (3,000 partners) in the integration tests.

### 8.4 Waves

| Setting | Default | Stored in |
|---|---|---|
| Wave distances | 10 km, 25 km, 50 km | `dispatch_policies` (per service category and city) |
| Offer window | 10, 15, 20 minutes | `dispatch_policies` |
| Partners per wave | 5 | `dispatch_policies` |
| Critical priority | All three waves at once, 10-minute window | `dispatch_policies` |
| After last wave | `UNASSIGNED` + Admin alert | — |

### 8.5 Manual assignment and reassignment

- Admin can assign an `UNASSIGNED` ticket to any eligible partner (eligibility shown, override allowed with reason).
- Reassignment first revokes the current assignment (`ticket_assignments.ended_at`, reason), notifies the old partner, then assigns the new one — never two active assignments.
- Partner **release** (from `ACCEPTED` or `ENGINEER_ASSIGNED`, i.e. before `ON_THE_WAY`) returns the ticket to `SEARCHING` with the releasing partner excluded; once per ticket per partner; counts against the partner scorecard.
- Admin reassignment is allowed from `ACCEPTED`, `ENGINEER_ASSIGNED`, `ON_THE_WAY` and `ON_HOLD` (transition rows in Section 9).

---

## 9. Ticket State Machine

| From | To | Actor | Guard / side effects |
|---|---|---|---|
| — | CREATED | Customer, Support (on behalf) | Site belongs to customer; idempotency key |
| CREATED | SEARCHING | System | Dispatch started |
| SEARCHING | ACCEPTED | Partner | Atomic accept (7.2) |
| SEARCHING | UNASSIGNED | System | No eligible partner or all waves expired |
| UNASSIGNED | ACCEPTED | Ops Manager | Manual assign with reason |
| UNASSIGNED | SEARCHING | Ops Manager, System | Retry dispatch (for example after new partners join, or automatically next morning for tickets created out of hours) |
| ACCEPTED | SEARCHING | Partner | Release with reason, before engineer travel; once per ticket per partner |
| ENGINEER_ASSIGNED | SEARCHING | Partner | Release with reason before `ON_THE_WAY`; assignment ended; same rules as above |
| ACCEPTED / ENGINEER_ASSIGNED / ON_THE_WAY / ON_HOLD | ACCEPTED | Ops Manager | **Reassign** to another partner with reason (8.5); old assignment ended, old users removed from rooms |
| ACCEPTED | ENGINEER_ASSIGNED | Partner | Engineer verified, active, belongs to partner |
| ENGINEER_ASSIGNED | ENGINEER_ASSIGNED | Partner | Change engineer (reason logged) |
| ENGINEER_ASSIGNED | ON_THE_WAY | Engineer | Live location sharing starts |
| ON_THE_WAY | ENGINEER_ASSIGNED | Engineer, Partner | Engineer aborts the trip (breakdown, emergency) with reason; partner assigns again |
| ON_THE_WAY | REACHED | Engineer | GPS within 300 m of site (configurable) or override with reason; arrival OTP if configured |
| REACHED | IN_PROGRESS | Engineer | At least 1 "before" photo |
| REACHED | ON_HOLD | Engineer | **Customer not available** (wait 15 min + call attempt logged); visit outcome `CUSTOMER_NOT_AVAILABLE`; customer asked to reschedule |
| IN_PROGRESS | ON_HOLD | Engineer, Partner | Reason code (parts, revisit, customer request) + next visit date; new `ticket_visits` row planned; SLA clock paused |
| ON_HOLD | ON_THE_WAY | Engineer | Revisit starts; SLA clock resumes |
| IN_PROGRESS | PENDING_CONFIRMATION | Engineer | Notes + at least 1 "after" photo; completion OTP issued |
| PENDING_CONFIRMATION | ON_HOLD | Customer | "Not fixed" with reason — a revisit is planned (the engineer has usually left, so not back to IN_PROGRESS) |
| PENDING_CONFIRMATION | COMPLETED | Customer (OTP/app), System (72 h auto), Ops Manager (override) | OTP valid; auto rule only if evidence present and no complaint |
| COMPLETED | CLOSED | Customer (rating) or System (after 72 h) | Closure period = 72 h after COMPLETED (calendar hours) |
| CLOSED | REOPENED | Customer (within 7 days), Ops Manager | Original history kept; same partner first |
| REOPENED | ENGINEER_ASSIGNED | Partner | Original partner accepts the reopen within 4 h |
| REOPENED | SEARCHING | System, Ops Manager | Original partner declines, does not respond in 4 h, or is suspended; original partner excluded |
| CREATED / SEARCHING / UNASSIGNED / ACCEPTED / ENGINEER_ASSIGNED | CANCELLED | Customer, Ops Manager | Reason; offers closed; partner counter released |
| ON_THE_WAY / REACHED / ON_HOLD | CANCELLED | Customer, Ops Manager | Reason; visit charge may apply (decision 17); engineer notified, location sharing stopped |

**Terminal states:** `CANCELLED`, and `CLOSED` after the 7-day reopen window.

**Stuck-state guard:** the 5-minute sweeper also finds tickets left in `CREATED` for more than 2 minutes (outbox or dispatch failure) and restarts dispatch, and tickets in `SEARCHING` with no pending offer and no scheduled wave.

**Flags** (`is_overdue`, `is_escalated`, `is_disputed`) are columns, not states, so they can apply to any state. A dispute is a row in `complaints` (owner Support, acknowledge in 48 h, resolve in 7 days) and sets `is_disputed` until resolved; it blocks auto-completion.

Implementation: a single `TicketStateMachine` service with a transition table in code (unit-tested 100%), checked inside the same transaction as the update (`WHERE status = :expectedFrom AND version = :version`).

---

## 10. SLA and Escalation Engine

| Concept | Design |
|---|---|
| SLA policy | Per priority and service category: `assign_within`, `reach_within`, `complete_within`, `calendar` (business hours or 24 × 7) |
| Business calendar | Working hours (default Mon – Sat, 08:00 – 20:00 IST) + `holiday_calendar` (national holidays + state holidays chosen by the **site's state**) |
| Due-time calculation | Computed on each transition and stored in `ticket_sla_timers` (`stage`, `due_at timestamptz`, `breached_at`, `paused_at`, `paused_total`) using **server time** only (`client_time` from devices is informational) |
| No-action timer | `tickets.last_action_at` updated by any meaningful action; reminder and escalation thresholds **by priority** (configurable): Critical 1 h / 2 h (24 × 7 clock), High 4 h / 8 h, Normal 24 h / 48 h, Low 48 h / 72 h (business hours) |
| Pause | `ON_HOLD` pauses the service SLA and the no-action timer; they resume on the next visit |
| Scheduling | Delayed BullMQ job per next threshold (deterministic `jobId`, 6.4), **plus** a sweeper every 5 minutes that queries `due_at < now()` — the database is authoritative |
| Alerts | `ticket_sla_alerts` (`level`, `channel`, `status PENDING/SENT/FAILED/SKIPPED`) — unique per ticket + level. The row is **inserted (claimed) before sending**; a unique-violation means another worker already owns the alert, so no duplicates |
| Customer view | "Reminder sent to service team" — never the partner name |

---

## 11. Data Model

### 11.1 Core relationships

```mermaid
erDiagram
  USERS ||--o| CUSTOMERS : "is"
  USERS ||--o| PARTNER_USERS : "is"
  USERS ||--o| ENGINEERS : "is"
  CUSTOMERS ||--o{ CUSTOMER_SITES : "has"
  CUSTOMER_SITES ||--o{ DEVICES : "has"
  CUSTOMER_SITES ||--o{ SITE_CONTACTS : "has"
  PARTNERS ||--o{ PARTNER_USERS : "employs"
  PARTNERS ||--o{ ENGINEERS : "employs"
  PARTNERS ||--o{ PARTNER_DOCUMENTS : "uploads"
  PARTNERS ||--o{ PARTNER_FINANCIALS : "submits"
  PARTNERS ||--o{ VERIFICATION_CHECKS : "undergoes"
  PARTNERS ||--o{ PARTNER_COVERAGE : "defines"
  PARTNERS ||--o{ PARTNER_SERVICES : "offers"
  CUSTOMERS ||--o{ TICKETS : "raises"
  CUSTOMER_SITES ||--o{ TICKETS : "located at"
  DEVICES |o--o{ TICKETS : "concerns"
  TICKETS ||--o{ TICKET_DISPATCHES : "offered via"
  PARTNERS ||--o{ TICKET_DISPATCHES : "receives"
  TICKETS ||--o{ TICKET_ASSIGNMENTS : "assigned via"
  TICKETS ||--o{ TICKET_VISITS : "visited in"
  TICKETS ||--o{ TICKET_EVENTS : "timeline"
  TICKETS ||--o{ TICKET_ATTACHMENTS : "evidence"
  TICKETS ||--o{ TICKET_SLA_TIMERS : "tracked by"
  TICKETS ||--o| TICKET_RATINGS : "rated by"
  ENGINEERS ||--o{ TICKET_VISITS : "performs"
```

### 11.2 Key tables (abbreviated; full DDL in Prisma schema + SQL migrations)

| Table | Key columns |
|---|---|
| `users` | `id uuid pk`, `user_type (ADMIN, PARTNER_USER, ENGINEER, CUSTOMER)`, `phone unique`, `email`, `password_hash null`, `status`, `mfa_enabled`, `preferred_language (en, ta, hi)`, `session_epoch` (incremented on suspension to invalidate access tokens), `last_login_at`, timestamps |
| `roles`, `user_roles`, `permissions` | Admin team roles (Super Admin, Ops Manager, Verification Officer, Support, Viewer); partner roles (Owner, Manager) |
| `customers` | `id`, `user_id`, `type (INDIVIDUAL, BUSINESS)`, `name`, `company_name`, `gstin null` |
| `customer_sites` | `id`, `customer_id`, `label`, address lines, `pincode`, `district`, `state`, `location geography(Point,4326)`, `is_default` |
| `devices` | `id`, `site_id`, `device_type_id`, `brand_id`, `model`, `serial_no`, `install_date`, `warranty_till`, `channels` |
| `partners` | `id`, `legal_name`, `trade_name`, `entity_type`, `gstin`, `pan`, `cin_or_udyam`, `base_location geography`, `approval_status (DRAFT, PENDING_REVIEW, INFO_REQUESTED, APPROVED, REJECTED)`, `status (ACTIVE, SUSPENDED, INACTIVE)`, `tier`, `max_open_tickets`, `max_radius_km`, `open_ticket_count`, `rating_avg`, `approved_by`, `approved_at`, `rejection_reason` |
| `partner_documents` | `id`, `partner_id`, `doc_type`, `file_id`, `expires_on`, `review_status`, `reviewed_by` |
| `partner_financials` | `id`, `partner_id`, `financial_year`, `turnover_paise`, `net_worth_paise`, `total_assets_paise`, `total_liabilities_paise`, `source (DECLARED, EXTRACTED, VERIFIED)`, `review_status`, `review_note` — sensitive fields encrypted |
| `verification_checks` | `id`, `partner_id`, `check_type (GST, PAN, MCA, UDYAM, BANK, CREDIT)`, `provider`, `status (PASS, FAIL, MANUAL_REVIEW, PENDING)`, `response_encrypted`, `consent_id`, `checked_at` |
| `partner_coverage` | `id`, `partner_id`, `type (PINCODE, RADIUS, POLYGON)`, `pincode`, `center geography`, `radius_km`, `coverage_area geography(Polygon)` (buffered circle for RADIUS, drawn area for POLYGON), `is_active` |
| `partner_services` | `partner_id`, `service_category_id`, `brands_supported[]` |
| `engineers` | `id`, `user_id`, `partner_id`, `display_name`, `photo_file_id`, `id_proof_file_id` (Aadhaar stored masked — last 4 digits only), `verified_at`, `skills[]`, `status`, `is_available`, `working_hours jsonb`, `leave_until` |
| `tickets` | `id`, `ticket_no unique (e.g. CS-2027-000123)`, `customer_id`, `site_id`, `device_id null`, `service_category_id`, `issue_type_id`, `priority`, `description`, `preferred_slot`, `location geography`, `pincode`, `status`, `partner_id null`, `engineer_id null`, `last_action_at`, `is_overdue`, `is_escalated`, `is_disputed`, `version`, `created_at`, `accepted_at`, `completed_at`, `closed_at` |
| `ticket_dispatches` | `id`, `ticket_id`, `partner_id`, `wave_no`, `rank_score`, `distance_km`, `offered_at`, `expires_at`, `response (PENDING, ACCEPTED, REJECTED, EXPIRED, CLOSED)`, `reject_reason`, `responded_at` — unique (`ticket_id`, `partner_id`) |
| `ticket_assignments` | `id`, `ticket_id`, `partner_id`, `engineer_id`, `assigned_by`, `started_at`, `ended_at`, `end_reason` |
| `ticket_visits` | `id`, `ticket_id`, `engineer_id`, `visit_no`, `planned_at`, `started_at`, `reached_at`, `reached_location`, `ended_at`, `outcome` |
| `ticket_events` | `id`, `ticket_id`, `from_status`, `to_status`, `event_type`, `actor_user_id`, `actor_role`, `note`, `client_time`, `created_at` (append-only) |
| `ticket_attachments` | `id`, `ticket_id`, `visit_id`, `file_id`, `stage (ISSUE, BEFORE, AFTER, DOCUMENT)`, `uploaded_by`, `gps`, `taken_at` |
| `ticket_otps` | `id`, `ticket_id`, `purpose (ARRIVAL, COMPLETION)`, `otp_hash`, `expires_at`, `attempts`, `verified_at` |
| `ticket_sla_timers`, `ticket_sla_alerts` | See Section 10 |
| `notifications`, `notification_deliveries` | Per-user inbox + per-channel delivery status and provider message ID |
| `file_objects` | `id`, `bucket`, `key`, `mime`, `size`, `sha256`, `scan_status`, `owner_type`, `owner_id`, `classification (PUBLIC, INTERNAL, SENSITIVE)` |
| `webhook_events` | `id`, `provider`, `provider_event_id`, `payload jsonb`, `received_at`, `processed_at`, `status` — unique (`provider`, `provider_event_id`) |
| `outbox_events` | `id`, `aggregate`, `aggregate_id`, `type`, `payload jsonb`, `created_at`, `published_at` — published rows purged after 7 days |
| `audit_logs` | `id`, `actor_user_id`, `action`, `entity`, `entity_id`, `before jsonb`, `after jsonb`, `ip`, `user_agent`, `created_at`, `prev_hash`, `row_hash` (hash chain) — append-only; no UPDATE/DELETE grants to any app role; exported daily to an S3 bucket with **Object Lock** (compliance mode) so even the DB owner cannot rewrite history; partitioned by month |
| `customer_partner_blocks` | `customer_id`, `partner_id`, `reason`, `created_by`, `is_active` — used by eligibility rule 7 |
| `complaints` | `id`, `ticket_id`, `raised_by`, `category (QUALITY, BEHAVIOUR, BILLING, DAMAGE, PRIVACY, OTHER)`, `status`, `owner_user_id`, `ack_due_at`, `resolve_due_at`, `resolution`, `closed_at` |
| `idempotency_keys` | `user_id`, `key`, `request_hash`, `response_status`, `response_body jsonb`, `created_at`, `expires_at` (7 days) — primary key (`user_id`, `key`) |
| `sessions` (refresh tokens) | `id`, `user_id`, `family_id`, `token_hash`, `parent_id`, `rotated_at`, `revoked_at`, `device_id`, `expires_at` |
| `notification_preferences` | `user_id`, `channel`, `event_group`, `enabled`, `quiet_hours`, `whatsapp_opt_in_at`, `opt_in_source` (consent record for WhatsApp/marketing; transactional OTP and safety alerts cannot be switched off) |
| Phase 2 placeholders | `customer_users` (several users per business customer), `quotes`, `invoices`, `payments`, `payouts`, `amc_contracts`, `parts_catalogue` — designed now so v1 IDs and money columns are compatible |
| `geo.pincodes` | `pincode`, `office_name`, `district`, `state`, `location geography`, `updated_at` — owned by the NestJS `geo` module; loaded from `geo_staging` (4.4); production bootstrap in the go-live runbook |
| Master data | `service_categories`, `issue_types`, `device_types`, `brands`, `sla_policies`, `dispatch_policies`, `holiday_calendar`, `notification_templates`, `app_settings` |

**Conventions:** UUID v7 primary keys, `created_at/updated_at` (`timestamptz`) on every table, soft delete only where legally required (`deleted_at`), money as integer paise, all geography in SRID 4326, enums as PostgreSQL enums or lookup tables, row-level `version` for optimistic locking on tickets/settings. High-volume append-only tables (`ticket_events`, `audit_logs`, `outbox_events`, `notification_deliveries`) are range-partitioned by month (pg_partman).

### 11.3 Data classification and retention (proposed)

| Class | Examples | Protection | Retention |
|---|---|---|---|
| Sensitive financial / KYC | Net worth, ITR, bank statements, credit report | KMS field encryption, private bucket, access audit | Active partner + 3 years; rejected applicants 180 days |
| Personal data | Customer name, phone, address, engineer ID proof | Encrypted at rest, masked in logs, role-scoped | Account life + 3 years, then anonymise |
| Operational | Tickets, events, ratings | Encrypted at rest | 7 years (aggregates kept) |
| Evidence media | Job photos/videos | Private bucket, presigned URLs | 3 years in S3 Standard-IA, then Glacier, delete at 7 years |
| Audit | Audit log | Append-only, hash chain, Object Lock export | 3 years minimum |
| Security logs | CloudTrail, ALB/WAF, VPC Flow, application logs | Stored in India (S3, log archive account) | **≥ 180 days** (CERT-In directions 2022); 1 year planned |

**Erasure vs backups:** when a DPDP erasure request is accepted, the live record is anonymised at once; copies in backups and old S3 versions expire through their normal lifecycle (≤ 12 months) and are never restored into production without re-applying the erasure list (`erasure_requests` table).

---

## 12. API Catalogue (v1)

All paths under `/api/v1`. Every endpoint appears in Swagger with request/response schemas, role tags and error codes.

| Area | Method and path | Role | Purpose |
|---|---|---|---|
| Auth | `POST /auth/otp/send`, `POST /auth/otp/verify` | Public | Customer and engineer OTP login |
| Auth | `POST /auth/login`, `POST /auth/2fa/verify` | Partner user, Admin | Password login + TOTP |
| Auth | `GET /auth/sso/microsoft`, callback | Admin | Optional company SSO |
| Auth | `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | All | Session lifecycle |
| App | `GET /app/config` | Public | Min app version, feature flags, support contact |
| Customer | `GET/POST/PATCH /customers/me`, `/customers/me/sites`, `/customers/me/sites/{id}/contacts`, `/customers/me/devices` | Customer | Profile, sites, devices |
| Tickets | `POST /tickets`, `GET /tickets/my`, `GET /tickets/{id}` | Customer | Create and track |
| Tickets | `POST /tickets/{id}/cancel`, `/reschedule`, `/confirm`, `/not-fixed`, `/rating`, `/reopen`, `/complaint` | Customer | Customer actions |
| Partner | `POST /partners/applications`, `PATCH /partners/applications/me`, `POST /partners/applications/me/submit` | Partner (applicant) | 4-step registration |
| Partner | `GET/PUT /partners/me/coverage`, `/partners/me/services`, `/partners/me/users` | Partner Owner | Configuration |
| Partner | `GET/POST/PATCH /partners/me/engineers`, `POST /partners/me/engineers/{id}/documents` | Partner Owner/Manager | Engineers |
| Partner | `GET/POST /partners/me/financials` | Partner Owner | Financial submissions |
| Offers | `GET /partner/offers`, `POST /partner/offers/{id}/accept`, `POST /partner/offers/{id}/reject` | Partner Owner/Manager | Dispatch offers |
| Partner tickets | `GET /partner/tickets`, `GET /partner/tickets/{id}`, `POST /partner/tickets/{id}/assign`, `/release`, `/notes` | Partner Owner/Manager | Fulfilment |
| Engineer | `GET /engineer/jobs`, `GET /engineer/jobs/{id}`, `POST /engineer/jobs/{id}/status`, `/location`, `/hold`, `/complete`, `/verify-otp`, `/parts` | Engineer | Field workflow |
| Files | `POST /files/presign-upload`, `GET /files/{id}/download-url` | Authenticated | Direct S3 transfer |
| Admin partners | `GET /admin/partners`, `GET /admin/partners/{id}`, `POST /admin/partners/{id}/approve`, `/reject`, `/request-info`, `/suspend`, `/reactivate`, `PATCH /admin/partners/{id}/tier` | Admin roles | Partner governance |
| Admin verification | `GET /admin/partners/{id}/financials`, `POST /admin/partners/{id}/verification/run`, `PATCH /admin/financials/{id}/review` | Verification Officer | Financial review |
| Admin tickets | `GET /admin/tickets`, `POST /admin/tickets/{id}/assign`, `/reassign`, `/cancel`, `/complete-override`, `/escalation/resolve` | Ops Manager | Control centre |
| Admin customers | `GET /admin/customers`, `GET /admin/customers/{id}` | Admin roles | Directory |
| Admin settings | `GET/PUT /admin/settings/*` (categories, issue types, SLA, dispatch, tiers, templates, holidays) | Super Admin | Configuration |
| Admin audit | `GET /admin/audit-logs` | Super Admin | Audit |
| Reports | `GET /admin/dashboard/summary`, `/map`, `/coverage-gaps`, `/partner-scorecards`; `POST /reports` (async export) | Admin roles | Dashboards and exports |
| Partner reports | `GET /partner/dashboard/summary`, `/charts` | Partner | Own performance |
| Geo | `GET /geo/pincodes?q=`, `GET /geo/pincodes/{pincode}`, `POST /geo/geocode` | Authenticated | Lookup |
| Notifications | `GET /notifications`, `POST /notifications/read`, `POST /devices/push-token` | All | Inbox and push tokens |
| Webhooks | `POST /webhooks/{provider}` | Providers | Inbound (Section 6.3) |
| Internal | `POST /internal/jobs/{id}/result` | data-service | Service-to-service only |

---

## 13. Security Architecture

### 13.1 Authentication

| User | Method | Session |
|---|---|---|
| Customer | Mobile OTP (6 digits, 5-minute expiry, 5 attempts, 3 sends per 15 minutes per number and IP) | Access 15 min + refresh 30 days |
| Engineer | Mobile OTP + device binding (one active device) | Access 15 min + refresh 7 days |
| Partner users | Email/phone + password (Argon2id); OTP 2FA recommended | Access 15 min + refresh 7 days |
| Admin | Microsoft Entra ID SSO (if company uses Microsoft 365) **or** password + mandatory TOTP | Access 10 min + refresh 12 h, idle timeout 30 min |

- Access tokens: JWT signed with asymmetric keys (ES256) from Secrets Manager, rotated every 90 days with key IDs.
- Refresh tokens: opaque, stored hashed, rotated on every use; reuse detection revokes the whole session family. A **20-second grace window** returns the same new token for a parallel refresh from the same device (mobile apps often refresh twice at once), so normal use does not trigger reuse detection.
- Suspending a user or partner revokes all sessions immediately: refresh tokens are revoked, `users.session_epoch` is incremented (the API checks the epoch, cached in Redis for 30 s, on every request, so old access tokens stop working within 30 s), and open sockets are disconnected.
- **OTP hardening:** OTPs stored as HMAC-SHA256 with a server-side pepper (a 6-digit plain hash can be brute-forced offline). Limits: 3 sends per 15 minutes and 10 per day per number, per-IP and per-device caps, CAPTCHA after the second send on web, alert on SMS volume spikes (SMS-pumping fraud). Completion OTP: 3 resends, then Support must verify.
- **Cookies:** the admin web calls the API through its own host (`admin.<domain>/api` → same CloudFront distribution), so refresh cookies stay first-party (`SameSite=Strict`) instead of cross-site.

### 13.2 Authorization

- **RBAC** for coarse permissions (`partner:approve`, `ticket:reassign`, `financial:view`, `settings:write`).
- **Ownership policies (CASL)** for every record: customer → own records; partner user → own partner's records; engineer → assigned jobs only; admin → by role.
- **Response DTOs per role:** `CustomerTicketView`, `PartnerOfferView` (masked), `PartnerTicketView`, `EngineerJobView`, `AdminTicketView`. Contract tests assert that customer views never contain partner identity fields.
- Deny by default: a new endpoint without a policy fails a CI check.
- **Database-level tenant isolation (v3.1):** partner-scoped tables (`tickets`, `ticket_*`, `engineers`, `partner_*`) have PostgreSQL **Row-Level Security** policies keyed on `current_setting('app.partner_id')`, set per transaction by the API for partner and engineer requests. Admin and worker roles use a separate DB role with `BYPASSRLS`. This protects against a missed CASL check, and against raw SQL: `$queryRaw` is allowed only in reviewed repository files (lint rule), never in controllers.

### 13.3 Data protection

- TLS 1.2+ everywhere; HSTS on web.
- Encryption at rest: RDS, S3, ElastiCache, EBS with KMS keys; **field-level encryption** (AWS KMS envelope) for net worth, bank details, KYB payloads.
- PII redaction in logs (phone, email, address, tokens).
- Presigned URLs: upload 10 minutes, download 5 minutes, scoped to one object. Uploads use **presigned POST** with a `content-length-range` condition (a presigned PUT cannot enforce size).
- Uploads: allow-list of MIME types checked by **magic bytes** after upload (not the client-declared type), size limits (photos 10 MB, video 100 MB, documents 20 MB), malware scan with **GuardDuty Malware Protection for S3**; files unusable — including thumbnail generation — until `scan_status = CLEAN`.
- EXIF metadata is stripped from customer-uploaded photos (GPS of the customer's home); engineer evidence photos keep server-recorded time and location in the database instead of in the file.
- Orphan cleanup: uploads never linked to a record within 24 h are deleted by an S3 lifecycle rule on the `incoming/` prefix.
- Audit: approvals, rejections, tier changes, reassignments, overrides, settings changes, exports and every financial-document view.

### 13.4 Application security baseline

- OWASP ASVS 5.0 Level 2 as the verification target; OWASP Top 10 and API Top 10 covered in code review checklist.
- Helmet headers, strict CORS allow-list, CSRF protection on cookie-authenticated web calls, rate limiting, request size limits.
- Parameterised queries only (Prisma and tagged `$queryRaw`).
- Secrets only from Secrets Manager; `.env` files never committed (pre-commit secret scan with gitleaks).
- Dependency and image scanning in CI (Dependabot, Trivy), SAST (CodeQL or Semgrep), DAST baseline (OWASP ZAP) on staging.
- Independent penetration test before go-live.

---

## 14. Mobile App Design Details

| Topic | Design |
|---|---|
| Architecture | Feature-first folders; presentation (widgets) → Riverpod controllers → repositories → generated API client / drift DB |
| Offline (Engineer) | Every action (status, notes, parts, photos) is written to a local **outbox** with an idempotency key and client timestamp, then synced in order by a background worker. **Conflict rules (v3.1):** queued actions do not carry the stale ticket `version`; each carries the `expectedFrom` status it was made in, and the server applies it if that transition is still valid (so action 2 does not fail just because action 1 bumped the version). **Additive data — notes, photos, parts — is never discarded**: it is attached to the ticket even if the status change is rejected. Only a status change that is no longer valid (for example ticket reassigned or cancelled) is rejected with `409`, shown to the engineer, and logged. Presigned upload URLs are requested at sync time, not at capture time |
| Photos | Captured in-app (gallery uploads optional by policy), compressed to ≤ 1600 px / ~400 KB, stamped with time and GPS, uploaded via presigned URL with retry |
| Location | Foreground location only while status is On the Way; sent every 30 s or 100 m; stopped at Reached. No background location permission needed (simplifies Play Store review) |
| Push | FCM data messages open the right screen via deep link; offers show a full-screen alert with countdown |
| Security | Tokens in secure storage; screenshots blocked on OTP and financial screens (Android `FLAG_SECURE`); app integrity check (Play Integrity / App Attest) in phase 2 |
| Updates | Forced update below minimum version from `/app/config`; staged rollouts in stores |
| Accessibility | Large tap targets, dynamic text sizes, high-contrast mode |

---

## 15. Notification Design

| Event | Customer | Partner | Engineer | Admin |
|---|---|---|---|---|
| Partner application submitted | — | Email | — | In-app + email |
| Partner approved / rejected / info requested | — | Email + in-app + SMS | — | — |
| New offer | — | Push + socket + in-app (sound) | — | — |
| Ticket accepted / engineer assigned | Push + SMS | — | Push | — |
| On the way / reached | Push | In-app | — | — |
| Completion OTP | SMS (DLT template) + push | — | — | — |
| Completed / rate us | Push + in-app | In-app | — | — |
| Unassigned | — | — | — | In-app + email (ops list) |
| No-action reminder (24 h for Normal; by priority, Section 10) | — | Push + in-app + email | Push | — |
| No-action escalation (48 h for Normal; by priority) | — | SMS or WhatsApp + push | — | In-app + email |
| Document expiring | — | Email + in-app | — | Weekly digest |

Templates are versioned in `notification_templates` per channel and language (the user's `preferred_language`, fallback English); SMS templates must match DLT-registered text exactly, including whitelisted URLs and call-back numbers. Delivery respects `notification_preferences` (quiet hours apply to non-urgent alerts only; WhatsApp only with a recorded opt-in).

---

## 16. Observability

| Signal | Tooling | Examples |
|---|---|---|
| Logs | Pino JSON → CloudWatch Logs (structured, request ID, user ID, ticket ID) | Errors, slow queries, webhook failures |
| Metrics | CloudWatch + OpenTelemetry custom metrics | API latency p95, 5xx rate, queue depth, failed jobs, socket connections, offers per minute, unassigned count |
| Traces | OpenTelemetry → AWS X-Ray | Ticket creation → dispatch → push |
| Mobile | Firebase Crashlytics | Crash-free users ≥ 99.5% |
| Business alerts | Worker → admin dashboard + email | Unassigned > 15 min, escalations, webhook failure spikes |
| Synthetic checks | CloudWatch Synthetics canaries | Login, create ticket, Swagger health |

Health endpoints: `GET /health/live` (process), `GET /health/ready` (DB, Redis) for ALB and ECS.

**v3.1 additions:**

| Item | Design |
|---|---|
| SLOs | API availability 99.9% / month (error budget ~43 min); offer delivery p95 < 10 s; socket event p95 < 2 s. Burn-rate alarms (fast: 2% budget in 1 h; slow: 10% in 3 days) page on-call |
| Trace propagation | W3C `traceparent` stored in every outbox row and BullMQ job payload (also into the Python worker), so one trace follows ticket → outbox → dispatch → push |
| Queue metrics | BullMQ metrics exporter: waiting, delayed, failed, oldest-job age per queue → CloudWatch alarms |
| On-call | PagerDuty/Opsgenie (or SNS → phone) rota from production go-live (week 15); severity matrix in the runbook (document 03 §14) |
| Time sync | All tasks use Amazon Time Sync (NTP) — required for log correlation and CERT-In |

---

## 17. Non-Functional Requirements

| Category | Target (v1) |
|---|---|
| Availability | 99.9% monthly for API and portals (production, Multi-AZ) |
| API latency | p95 < 300 ms reads, < 500 ms writes (excluding uploads) |
| Dispatch speed | First wave offers delivered < 10 s after ticket creation (p95) |
| Real-time delivery | Socket events < 2 s (p95) |
| Design capacity | 100,000 customers, 3,000 partners, 15,000 engineers, 5,000 tickets/day, 5,000 concurrent sockets; horizontal scale to 5× without redesign |
| Recovery | AZ failure: no data loss, 1 – 2 min failover · data corruption: RPO ≤ 5 min, RTO ~1 h · full region loss: RPO ≤ 15 min (cross-Region automated backups), RTO ≤ 12 h in v1 (≤ 4 h once a pre-built DR stack exists at growth stage) — see document 03, Section 15 |
| Mobile | Cold start < 3 s on mid-range Android; usable on 3G; APK < 40 MB |
| Web | Lighthouse performance ≥ 85 on public pages; WCAG 2.2 AA |
| Security | OWASP ASVS 5.0 L2; zero critical/high findings open at launch |
| Data residency | All production databases, files and backups in AWS India regions. Some processing happens outside India and is disclosed in the privacy notice: CloudFront edge caching, FCM/Crashlytics (Google), Google Maps, GitHub (source code only, no customer data) |
| Maintainability | ≥ 80% unit coverage on domain modules (state machine 100%); every API in OpenAPI |

---

## 18. Testing Strategy

| Level | Tools | Focus |
|---|---|---|
| Unit | Jest (NestJS), Vitest (Next.js), pytest (Python), flutter_test | State machine, ranking, SLA calculation, policies, validators |
| Integration | Testcontainers (PostGIS + Redis), Supertest | Repositories, geo queries, queues, outbox |
| Contract | OpenAPI schema validation, Schemathesis (fuzzing), `oasdiff` breaking-change check | API stays compatible with released apps |
| End-to-end web | Playwright | Partner registration → approval → ticket → completion |
| Mobile | integration_test, Maestro flows, Firebase Test Lab device matrix | Offline engineer flow, push deep links |
| Load | k6 | 50 partners accepting the same ticket; 5,000 sockets; 20 tickets/second burst |
| Soak | k6 (8 h at expected peak) | Memory leaks, queue growth, connection pool exhaustion |
| Job contracts | JSON Schema tests in Node and Python CI | `py.*` job payloads stay compatible between producer and consumer |
| Resilience | Scripted failover in staging | RDS reboot with failover, Valkey primary failover, killing worker tasks — no lost tickets, offers or alerts |
| Migrations | CI applies all migrations to a copy of the previous release's schema with seed data | Expand → migrate → contract is respected; no locking migrations |
| Restore drill | Quarterly | Restore RDS snapshot + PITR into a test account; measured RTO recorded |
| Security | ZAP baseline, Trivy, CodeQL, manual pen test | Authorization bypass, IDOR, RLS bypass, injection, file upload, SSRF |
| UAT | Business users in staging | Real scenarios in the pilot city |

**Critical scenarios that must pass before launch:**

1. Two partners accept the same ticket at the same millisecond → exactly one winner.
2. A partner cannot accept a ticket it was never offered (direct API call).
3. A customer API response never contains partner name, phone or GSTIN.
4. A partner cannot read another partner's tickets, engineers or financials by changing IDs.
5. An engineer sees only assigned jobs; after reassignment, access is lost immediately.
6. A suspended partner receives no new offers, and its old refresh token stops working.
7. Invalid transitions (for example SEARCHING → COMPLETED) are rejected.
8. Completion without "after" photos or valid OTP is rejected (except audited override).
9. A lost delayed SLA job is caught by the sweeper within 5 minutes.
10. A duplicate webhook (same provider event ID) is processed once.
11. Notification failure does not roll back the business transaction.
12. Offline engineer actions sync in order after reconnecting, without duplicates.
13. A financial-document view by an admin creates an audit entry.
14. Disallowed file types or infected files are rejected and never served.
15. OTP brute force is blocked after 5 attempts.
16. A partner at its tier limit, or suspended while holding open offers, cannot accept another ticket.
17. Offline engineer queues three actions; the second and third still apply after the first changes the ticket version; photos captured offline are kept even if a status change is rejected.
18. Suspended user's access token stops working within 30 s and their open socket is disconnected.
19. A webhook whose enqueue step fails is still processed (outbox + sweeper).
20. Every transition in the business status diagram (document 01 §6) exists in the state machine table, and no other.

---

## 19. Repository and Engineering Standards

```
cctv-platform/
├─ apps/
│  ├─ api/                 NestJS (http + websocket entrypoint, worker entrypoint)
│  ├─ admin-web/           Next.js
│  └─ portal-web/          Next.js (customer, partner, public pages)
├─ services/
│  └─ data-service/        Python FastAPI + BullMQ Python worker
├─ mobile/
│  ├─ customer_app/        Flutter
│  ├─ partner_app/         Flutter (partner + engineer)
│  └─ packages/            core_ui, api_client (generated Dart), l10n
├─ packages/
│  ├─ shared/              TS enums, Zod schemas, constants
│  ├─ api-client/          Orval-generated TS client + hooks
│  └─ config/              eslint, tsconfig, prettier
├─ infra/
│  ├─ terraform/           modules/ + envs/dev, staging, prod
│  └─ docker/              docker-compose.local.yml
├─ docs/                   this design pack, ADRs, runbooks
└─ .github/workflows/      CI/CD pipelines
```

| Standard | Rule |
|---|---|
| Monorepo tooling | pnpm workspaces + Turborepo (TypeScript), Melos (Flutter), uv (Python) |
| Branching | Trunk-based: short-lived feature branches → `main`; release tags deploy to production |
| Reviews | Pull request with at least 1 approval (2 for auth, dispatch, payments); CODEOWNERS per module |
| Commits | Conventional Commits; changelog generated per release |
| Decisions | Architecture Decision Records (ADRs) in `docs/adr` |
| Migrations | Prisma migrations + reviewed SQL for PostGIS/indexes; backward-compatible (expand → migrate → contract). Run by a **one-off ECS task** in the deploy pipeline before the new service version starts. Index builds use `CREATE INDEX CONCURRENTLY` in separate, non-transactional SQL migration files (Prisma wraps migrations in a transaction). PostGIS extension upgrade is a checklist step of every PostgreSQL major-version upgrade |
| Seeding | Local: demo data. Production: master data (categories, issue types, SLA and dispatch policies, holidays, templates) and the all-India pincode table loaded by an idempotent bootstrap task, run once per environment |
| Config | Twelve-factor: environment variables injected from Secrets Manager/SSM; never committed |
| Code quality | ESLint + Prettier, Ruff + mypy, `dart analyze` + very_good_analysis; all enforced in CI |

### 19.1 Local development

`docker compose -f infra/docker/docker-compose.local.yml up` starts:

| Service | Image | Purpose |
|---|---|---|
| PostgreSQL + PostGIS | `postgis/postgis:17-3.5` | Database |
| Redis | `valkey/valkey:8` | Queues, sockets |
| LocalStack (S3) | `localstack/localstack` | S3-compatible storage (replaces MinIO: its community images are no longer maintained) |
| Mailpit | `axllent/mailpit` | Catch emails |
| api, worker, data-service, admin-web, portal-web | Local builds with hot reload | Application |

Seed script loads master data, sample pincodes for one district, demo partners, engineers and customers.

---

## 20. Architecture Decision Records (summary)

| ADR | Decision | Status |
|---|---|---|
| 001 | Modular monolith (NestJS) instead of microservices | Accepted |
| 002 | PostgreSQL + PostGIS instead of MongoDB | Accepted — relational transactions, geo queries, reporting |
| 003 | Flutter instead of React Native | Accepted — one codebase, strong performance, team plan |
| 004 | Python FastAPI as internal data service only | Accepted — no duplicated business logic (see proposal T-1, §20.1: defer to phase 2) |
| 005 | Socket.IO with Redis adapter on ALB instead of API Gateway WebSocket | Accepted — simpler, same codebase |
| 006 | BullMQ (Node and Python) instead of SQS + separate workers | Accepted — delayed jobs, one queue technology |
| 007 | Transactional outbox for events | Accepted |
| 008 | ECS Fargate instead of EKS / App Runner / Lambda | Accepted — see document 03 |
| 009 | Prisma + raw SQL for PostGIS | Accepted — revisit if geo usage grows (Drizzle/TypeORM) |
| 010 | Two Next.js apps (admin separate) | Accepted — security isolation |
| 011 | PostgreSQL Row-Level Security for partner-scoped tables | Accepted in v3.1 — defence in depth behind CASL |
| 012 | Offline sync by expected status, additive data never discarded | Accepted in v3.1 |

### 20.1 Proposed changes — need approval (v3.1)

These come from review round 2. They change the architecture, so they are **not** applied to the design above until approved (owner: tech lead + sponsor, by week 2). Management sees them as proposals P-2 and P-3 in document 01 §13.1.

| # | Proposal | Why | Impact if approved |
|---|---|---|---|
| T-1 | **Defer the Python data service to phase 2.** Do Textract calls, Excel/PDF exports and the pincode ETL in the Node worker (AWS SDK, exceljs, a PDF library) | Removes a second language, ORM, deployable and cross-language job contracts for a team with 2 backend developers; v1 load (~0.06 tickets/s) does not need it | One fewer ECS service (~US$ 20–30/month), less DevOps work; Python returns in phase 2 for ML/fraud models |
| T-2 | **Valkey only** (drop "or Redis OSS") on ElastiCache and locally | Valkey is open source (BSD), cheaper on ElastiCache and fully compatible with BullMQ and Socket.IO adapter | Wording change only; ~20% lower cache cost |
| T-3 | **PostgreSQL 18** instead of 17 on RDS (if RDS + PostGIS 3.5/3.6 support is confirmed at sprint 0) | Starts on the newest major version: longer support life, delays the first major upgrade | Test PostGIS and Prisma compatibility in sprint 1 |
| T-4 | **Node.js — newest Active LTS at sprint 0** (Node 24 or 26; confirm on nodejs.org) | Longest remaining support window at launch | Base image tag only |
| T-5 | **Consider pg-boss (PostgreSQL queue) instead of BullMQ** — recorded as an alternative | Takes Redis out of the correctness path and merges outbox + queue | Not recommended for v1 unless T-1 is approved and the team prefers fewer moving parts; decide at sprint 0 |
