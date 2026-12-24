# AnexTicket: Complete Application Walkthrough (up to Phase 5)

> **Who this is for:** you (the project owner), so you can demo AnexTicket to your manager and answer technical questions.
> **Based on:** the actual code in this repo, checked on 2026-12-22 (commits up to `6980c65` plus the uncommitted Phase 5 work). Where something was planned but not built, this doc says so.
> **Format:** each section has the English explanation first, then a **Tanglish** box to help you remember it.
> **Labels used:** 🖥️ **Frontend** (browser) · 🔌 **API** (HTTP call) · ⚙️ **Backend** (NestJS logic) · 🗄️ **DB** (PostgreSQL)

---

## 0. Read this first: demo readiness (status on 2026-12-22)

| # | Item | Status | What to do |
|---|------|--------|-----------|
| 1 | Portal web `:3000` and Admin web `:3001` | ✅ Running | Nothing |
| 2 | Docker infra (Postgres `:5434`, Valkey `:6380`, LocalStack `:4566`, Mailpit `:8025`) | ✅ Running | Nothing |
| 3 | **API `:4000`** | ❌ **Not running** | Start it (section 1). Without it, login and every page fail. |
| 4 | **Phase 5 DB migration** `20261227000001_phase5_ops_reports` | ❌ **Not applied to the dev DB** (last applied: `phase4f`) | Run `pnpm db:migrate:deploy` before the demo. Without it, Control Centre, Reports, Scorecards and Settings → Operations fail. |
| 5 | **Bug: the partner's "Service Requests" pages can't be opened** | ❌ Real bug (in committed code since Phase 4b) | `apps/admin-web/src/app/partner/requests/page.tsx:40` and `.../[id]/page.tsx:59` use `<AdminShell>` with no `scope="PARTNER"`. A partner user is bounced to `/partner`, so **the partner cannot assign an engineer from the UI**. The fix is one line per file. Workaround: section 5, step W3.4. |
| 6 | Dev DB content | 71 users, 1 ticket | The seed adds demo accounts. The demo customer has **no site**, so you add one during the demo. |

> **Tanglish:** Demo-ku munnaadi moonu vishayam paarunga. (1) API (port 4000) ippo odala, adha start pannanum. (2) Phase 5 migration DB-la innum apply aagala, adhanaala `pnpm db:migrate:deploy` run pannanum. Illana Control Centre, Reports, Scorecards pages error kaattum. (3) Partner login pannina "Service Requests" page open aagadhu. Idhu code bug (`scope="PARTNER"` missing). Fix rendu line thaan. Neenga sonna naan fix panren. Illana demo-la Swagger vazhiya engineer assign pannalaam (W3.4 paarunga).

---

## 1. Start the application

### 1.1 What runs where

| Service | URL | Who uses it | Tech |
|---|---|---|---|
| **Support & Field Portal** (`apps/portal-web`) | http://localhost:3000 | Customers + Field Engineers (same login) | Next.js 15 |
| **Operations Portal** (`apps/admin-web`) | http://localhost:3001 | AnexSECURE Admins + Service Partners | Next.js 15 |
| **API** (`apps/api`) | http://localhost:4000/api/v1 | Both web apps | NestJS 11 |
| Swagger (API docs, try-it-out) | http://localhost:4000/api/docs | Developers / demo | OpenAPI |
| API health | http://localhost:4000/health/live and `/health/ready` | Monitoring | — |
| Mailpit (fake email inbox) | http://localhost:8025 | Dev: see emails, OTP copies, reset codes | Docker |
| Python data service (optional) | http://127.0.0.1:8000/health/live | Nothing calls it yet (scaffold) | FastAPI |
| PostgreSQL 17 + PostGIS | localhost:5434 | API only | Docker |
| Valkey 8 (Redis-compatible) | localhost:6380 | API only | Docker |
| LocalStack S3 | localhost:4566 | File uploads (photos, docs, exports) | Docker (profile `s3`) |

### 1.2 Start steps (from `c:\Workspace\AnexTicket`)

```bash
# 1. Infra (already running now). Use the s3 profile so photo/doc uploads and exports work
pnpm infra:up:s3

# 2. One time: apply the Phase 5 migration + regenerate the Prisma client + re-run the seed (safe to re-run; uses upserts)
pnpm db:migrate:deploy
pnpm db:generate
pnpm db:seed

# 3. Apps
pnpm dev            # everything (builds shared + api-client first, then api + both webs via turbo)
# or one by one:
pnpm dev:api        # http://localhost:4000   <-- this is the one not running now
pnpm dev:portal     # http://localhost:3000
pnpm dev:admin      # http://localhost:3001
pnpm dev:data       # optional Python service on :8000
```

**How to check it works:**
1. Open http://localhost:4000/health/ready. Expect `"status":"ready"` with postgres and valkey both ok.
2. Open http://localhost:3001. The Admin login page loads. A red banner saying "Connection to AnexTicket API degraded" means the API is down.
3. Open http://localhost:3000. The Portal login page loads.

**Things to know:**
- In dev there is no fixed JWT key. The API makes a new key each time it starts, so **restarting the API logs everyone out**. That's expected.
- The first page load in `next dev` is slow (it compiles on demand). Open each page once before the demo.

> **Tanglish:** Mooonu app irukku. Portal (3000): customer, engineer use pannuvanga. Admin (3001): AnexSECURE admin, partner use pannuvanga. API (4000): rendu web app-um idha thaan call pannum. Database, Redis, S3, Mailpit ellam Docker-la odudhu. Demo-ku munnaadi `pnpm db:migrate:deploy`, `pnpm db:generate`, `pnpm db:seed`, apparam `pnpm dev:api` run pannunga. `/health/ready` "ready" nu kaattina API OK. API restart pannina ellarum logout aaiduvaanga, adhu normal thaan (dev mode-la JWT key ovvoru start-layum pudhusaa generate aagum).

---

## 2. Login process

### 2.1 Test credentials (from `apps/api/prisma/seed.ts` + README; nothing invented)

**Password for every password account:** `AnexTicket@2027!`
**TOTP secret for pre-enrolled admins:** `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`

| App | Login | Name / Role | Method |
|---|---|---|---|
| Admin :3001, "AnexSECURE Admin" tab | `admin@anexticket.local` | Super Admin (all permissions) | Password, then 2FA. The first login shows a QR to scan. |
| Admin :3001, "AnexSECURE Admin" tab | `ops@anexticket.local` | Meena Iyer, Operations Manager | Password + TOTP (seed secret) |
| Admin :3001, "AnexSECURE Admin" tab | `verify@anexticket.local` | Priya Nair, Verification Officer | Password + TOTP (seed secret) |
| Admin :3001, "AnexSECURE Admin" tab | `support@anexticket.local` | Karthik Rao, Support Agent | Password + TOTP (seed secret) |
| Admin :3001, "Service Partner" tab | `partner@anexticket.local` | Arjun Menon, owner of **Sentinel Vision** (Tier A, Chennai T Nagar, CCTV + IAS) | Password only |
| Admin :3001, "Service Partner" tab | `partner2@anexticket.local` | Deepa Sundaram, owner of **Kavach Eye** (Tier B, Velachery, CCTV, no verified engineer) | Password only |
| Portal :3000, Mobile OTP | `+919000000030` | Meera Krishnan, **Customer** (Chennai 600018) | OTP |
| Portal :3000, Mobile OTP | `+919000000020` | Suresh Kumar, **Engineer** `AXE-DEMO0001` of Sentinel Vision, CCTV skill, VERIFIED | OTP |

No Management Viewer or Partner Manager user is seeded. Those roles exist in code only.

**Setting up TOTP for ops/verify/support:** in Google Authenticator or Microsoft Authenticator, choose "Enter a setup key" and paste `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` (time-based). For `admin@`, scan the QR shown on first login. If you already did that earlier, use the entry you created then.

### 2.2 Admin / Partner login (http://localhost:3001)

**Steps:**
1. Open http://localhost:3001. When you're logged out, `/` shows the login page.
2. Pick a tab: **AnexSECURE Admin** or **Service Partner**.
3. Fill the form. In dev, the demo email is pre-filled.
   - "Work Email" (admin) or "Work Email or Mobile" (partner)
   - Password `AnexTicket@2027!`
4. Click **Continue to 2FA** (admin) or **Sign In to Partner Desk** (partner).
5. Admin only: 2FA.
   - First time: a QR code appears (drawn in the browser; the secret never leaves it). Scan it. "Can't scan? View manual setup key" shows the key as text.
   - Type the 6-digit code from the app, then click **Verify & Open Console**.
6. Result: an admin lands on `/` (Command Center); a partner lands on `/partner` (Partner Desk).

**What happens behind the scenes:**
- 🔌 `POST /api/v1/auth/login {identifier, password, portal: "ADMIN" | "PARTNER"}`
- ⚙️ The API finds the user by email or phone; a bare 10-digit number gets `+91` added. It checks the password with argon2.
  - Wrong password 5 times: account locked for 15 minutes (`429 ACCOUNT_LOCKED`).
  - Wrong portal (for example a customer on the admin tab): generic `401 INVALID_CREDENTIALS`.
  - Partner company not yet approved: `403 PARTNER_PENDING_APPROVAL`. The UI then shows a link to `/apply`.
  - Admin user: no tokens yet. The API returns `{requiresMfa: true, mfaSetupRequired, challengeToken}`. The challenge token is a 5-minute JWT.
- 🔌 `POST /auth/2fa/setup` (first time) returns the secret and an `otpauth://` URI. 🖥️ The browser turns it into a QR code.
- 🔌 `POST /auth/2fa/verify {challengeToken, code}`
  - ⚙️ Checks the TOTP (±30 s allowed). The secret is stored AES-encrypted in 🗄️ `users`.
  - Creates a **session**:
    - **Access token:** an ES256 JWT, 10 minutes for admins, 15 minutes for others. Kept **in browser memory only**.
    - **Refresh token:** random 48 bytes, sent as the httpOnly cookie `at_refresh`. 🗄️ `sessions` stores only its SHA-256 hash.
  - Admin refresh lifetime is 12 hours; partner 7 days.

### 2.3 Customer / Engineer login (http://localhost:3000)

**Steps:**
1. Open http://localhost:3000. Two tabs: **Mobile OTP** (default) and **Email**.
2. Mobile OTP:
   - The phone field is pre-filled with `+919000000030` (customer). For the engineer, change it to `+919000000020`.
   - Click to send the OTP. 🔌 `POST /auth/otp/send {phone, audience:"PORTAL"}`
   - **Where the OTP appears in dev:** a notice at the top-right ("Your OTP Code [Dev Mode]") with a Copy button, because `.env` has `DEV_EXPOSE_OTP_PREVIEW=true`. It is also printed in the API terminal as `[DEV OTP] ...` and copied to Mailpit (http://localhost:8025).
   - Type the 6 digits. 🔌 `POST /auth/otp/verify`
   - "Resend OTP" is enabled after 30 s. "Change number" goes back.
3. Result: both roles land on `/dashboard`. The menu depends on the user type the API returns: **CUSTOMER** sees Home / Requests / Sites & devices / Profile; **ENGINEER** sees Home / My jobs.
4. Email tab: email + password. Works only if the customer set a password at signup. The demo customer has an email in the seed but logs in by OTP. **"Forgot password?"** appears only on this tab.

**OTP rules (⚙️ `otp.service.ts`):**
- 6 digits, valid 5 minutes, at most 5 tries, each code works once.
- Send limits: 3 per 15 minutes per phone, 10 per day per phone, 20 per 15 minutes per IP. Above that: `429 OTP_RATE_LIMITED`.
- 🗄️ Stored as an HMAC (never plain text) in `otp_requests`.
- An unknown phone on the portal **auto-creates a customer account** named "Customer". An unknown engineer phone gets `404 ENGINEER_NOT_REGISTERED`.

### 2.4 Session handling (both apps)

- 🖥️ When the page loads, the app calls `POST /auth/refresh` (uses the cookie), then `GET /auth/me`.
- If any API call returns 401, the shared client (`packages/api-client/src/http-client.ts`) refreshes once and retries the call.
- **Refresh rotation:**
  - Every refresh gives a new refresh token.
  - If an old one is reused after a 20 s grace window, the API assumes it was stolen and **revokes the whole session family** (`REFRESH_TOKEN_REUSED`).
- **Logout:** `POST /auth/logout` revokes the session and clears the cookie.
- **Suspend or password reset:** bumps `sessionEpoch`, so every existing token stops working within about 30 s (`SESSION_REVOKED`).

> **Tanglish:** Admin app-la email + password pottu, apparam Google Authenticator 6-digit code (2FA) podanum. Admin@ account mudhal login-la QR kaattum, adha scan pannunga. Partner-ku 2FA illa, password mattum thaan. Portal-la customer, engineer rendu perum mobile OTP vechu login pannuvanga. Dev mode-la OTP top-right corner-la toast-aa varum (API terminal-layum Mailpit-layum varum). Login aanadhum access token browser memory-la mattum irukkum (10 to 15 nimisham). Refresh token httpOnly cookie-la irukkum. Adhanaala JavaScript-aala thirudamudiyaadhu. 5 thadava thappu password pottaa 15 nimisham lock aagum.

---

## 3. Admin Dashboard: "Command Center" (http://localhost:3001/)

**Who sees it:** ADMIN users with `dashboard:admin_read`. A partner opening it is sent to `/partner`.

**Data sources** (🔌 all loaded when the page opens):
- `GET /admin/overview`: counts + last 6 audit events
- `GET /admin/overview/maps`: map pins, customer clusters, breakdowns
- `GET /settings/master-data`: categories, SLA policies, holidays, settings
- `GET /admin/partners`: partner list (only with `partner:read_all`)

| Row | What you see | Where the numbers come from |
|---|---|---|
| 1 | Navy **"AnexGATE Service Hub"** card: "X of Y partners active across India", arc gauge, Active / Pending KYB / Mapped pins tiles | Counts from 🗄️ `partners` by approval status |
| 1 | **Partner fleet** tiles (up to 30): white = approved, translucent = info requested, red = pending. Click one to open `/partners/[id]` | `partners` |
| 1 | 4 KPI cards: **Total users** (→ /users), **Verified partners**, **Customers**, **PostGIS PIN codes** | Counts from `users`, `partners`, `customer_profiles`, `geo.pincodes` |
| 2 | **Partner onboarding pipeline** bar (Pending / Info request / Approved / Rejected + approval rate) and **Waiting for approval** (up to 4, each with a Review button) | `partners.approval_status` |
| 3 | Two **Leaflet maps**: partner network (filter All / Approved / Pending, fullscreen) and customer presence grouped by PIN (no phone or address shown, for privacy) | Partner coverage pins + customer pincode clusters. The API geocodes up to 5 missing pincodes per call. |
| 4 | Partner **tier mix** (A/B/C), **product line coverage**, **Priority SLA windows** ("Configure" → /settings) | `partners.tier`, `partner_services`, `sla_policies` |
| 5 | **Recent immutable audit events** table (#, action, actor, entity, IST time), with a "Full chain" link | `audit_logs` |

**Header (every admin page):**
- Ctrl+K quick-jump. It searches menu names only, not data.
- Light/Dark toggle.
- 🔔 **Action Center:** pending partners, open info requests, API health.
- **Sign out.**
- The menu shows badge counts: pending partners, and tickets waiting in triage.
- The shell checks `GET /health/ready` every 30 s. If that fails, it shows a red "API degraded" banner with "Retry now".

> **Tanglish:** Command Center thaan admin-oda home page. Ingay partners evlo per active, evlo per approval-kaga wait pannraanga, India map-la partners enga irukaanga, customers enga irukaanga, partner tier (A/B/C), product coverage, SLA time limits, latest audit events, ellam oru paarvai-la theriyum. Ellaa number-um live DB-la irundhu varudhu (`/admin/overview`, `/admin/overview/maps` APIs). Customer map-la phone, address kaatta maattom, pincode count mattum thaan kaattuvom (privacy).

---

## 4. Page-by-page walkthrough

### 4A. Operations Portal (http://localhost:3001)

The admin menu shows only the items the user's permissions allow:

| Menu | Route | Permission | Phase |
|---|---|---|---|
| Command Center | `/` | dashboard:admin_read | 1 |
| Control Centre | `/control-centre` | ticket:read_all | **5** |
| Service Requests | `/requests` | ticket:read_all | 3–4 |
| Complaints | `/complaints` | complaint:read_all | 4f |
| Partners | `/partners` | partner:read_all | 1–2 |
| Scorecards | `/scorecards` | reports:read | **5** |
| Reports | `/reports` | dashboard:admin_read | **5** |
| Engineers | `/engineers` | engineer:verify | 2 |
| Users & Access | `/users` | admin_users:manage | 1 |
| Audit Chain | `/audit` | audit:read | 1 |
| Policy Settings | `/settings` | settings:read | 1, 5 |

Partner menu: **Partner Desk** (`/partner`), **Service Requests** (`/partner/requests`, blocked by the bug), **Coverage Areas** (`/partner#coverage`).

> **Tanglish:** Sidebar-la ovvoru menu-um permission irundha mattum thaan theriyum. Super Admin-ku ellaa menu-um theriyum. Support Agent-ku Audit, Users menu theriyaadhu. Partner login pannina 3 menu mattum varum.

---

#### `/control-centre`: Control Centre (Phase 5, needs the migration)

**Purpose:** the live "what needs attention right now" screen for operations.

- 🔌 `GET /admin/control-centre`. Refreshes every 60 s and also whenever a realtime ticket event arrives (WebSocket). The chip shows "Live" and "updated HH:MM".
- **11 counters:** Open requests · Waiting for a partner · In the field · SLA missed · Due within the hour · On hold · Waiting for OTP · Disputed · Complaints overdue · Raised today · Completed today
- **"Needs action now" list:**
  - Filter chips by reason: `SLA_BREACHED`, `SLA_DUE_SOON`, `WAITING_ALLOCATION`, `COMPLAINT_OVERDUE`, `COMPLAINT_OPEN`, `ON_HOLD_LONG`, `OTP_PENDING_LONG`.
  - Click a row to open `/requests/[id]`.
  - Empty state: "Nothing needs action right now."
- **Operations map** (🔌 `GET /admin/dashboard/map`, every 120 s):
  - Teal circles: partner coverage areas
  - Orange dashed markers: pincodes with demand but no partner (the popup names the nearest partner)
  - Navy markers: open requests (red when the SLA is missed)
- ⚙️ **How the reasons are decided** (`ops/control-centre.service.ts`, thresholds come from the `ops_rules` setting):
  - "Due soon" = within 60 minutes
  - "Waiting too long" = more than 240 minutes
  - "Hold long" = more than 24 hours
  - "OTP pending long" = more than 24 hours

> **Tanglish:** Idhu operations team-oda "ippo enna pannanum" screen. SLA miss aana tickets, partner illaama wait pannra tickets, romba neram hold-la irukura tickets, complaints overdue, ellam reason-wise list-aa varum. Map-la partner coverage, partner illaadha pincodes (orange), open tickets ellam theriyum. Ovvoru 60 second-um, illana WebSocket event vandha udane, auto-refresh aagum.

---

#### `/requests`: Service Requests (admin queue)

- **Filters:**
  - Status pills: **Open** (default) / New / In triage / Allocated / Cancelled / All
  - "SLA breached" toggle
  - Search "Ticket no, customer, phone, pincode…" (300 ms debounce)
  - Dropdowns: priority, product, status
- 🔌 `GET /admin/tickets?page&pageSize=25&status&priority&productLine&sla&q`. Paging is done on the server.
- ⚙️ **Sort order:** priority first (CRITICAL on top), then oldest first.
- **Columns:**
  - Request: ticket no `AS-2026-000123`, issue, product, plus a **LIVE** chip if it changed in the last 2 minutes
  - Customer, Location, Priority, SLA badge
  - Status (with a Disputed flag and the partner name)
  - Preferred visit
  - Age: red when New or In triage for more than 4 h; also shows the photo count
- The menu badge counts tickets in `ADMIN_TRIAGE`.
- Small text issue: the page header still says "dispatch follows in Phase 4b". That's old wording.

> **Tanglish:** Customer raise panna ellaa ticket-um mudhalla inga thaan varum (admin-first rule). CRITICAL tickets mela varum, apparam pazhaya tickets. Search box-la ticket no, customer peyar, phone, pincode ellam search pannalaam.

---

#### `/requests/[id]`: Request detail (the main admin work screen)

**Header:** ticket no, status, priority, SLA, Disputed flag, issue, product, age.

**Actions:**

| Button | Permission | What you enter | 🔌 API | Result |
|---|---|---|---|---|
| **Allocate partner** (scrolls to the `#allocate` panel) | ticket:allocate_partner (Super Admin, Ops Manager) | Pick a partner card → optional note → Allocate | `GET .../partner-candidates`, then `POST /admin/tickets/{id}/allocate {partnerId, note, expectedVersion}` | ADMIN_TRIAGE → **ALLOCATED**. Partner's open count +1. Partner gets notified. |
| **Move to another partner** | ticket:allocate_partner | New partner + **reason (10–500 characters, required)** + note | `POST .../reallocate` | Ticket goes to the new partner. The old partner loses it (live "TICKET_REMOVED"). Refused once the engineer is on site. |
| **Cancel request** | ticket:cancel | Reason (required, up to 500) | `POST .../cancel` | **CANCELLED**. Works from any non-final status. |
| **Complete without OTP** | ticket:complete_override | Reason (10–500) | `POST .../complete-override` | PENDING_CONFIRMATION → **COMPLETED**, marked `ADMIN_OVERRIDE`, audited. Used when the customer can't give the code. |
| Complaint **Acknowledge** / **Resolve** | complaint:resolve | Optional message / required resolution (10–2000) | `POST /admin/complaints/{id}/acknowledge` / `resolve` | The complaint moves forward and the dispute flag is cleared on resolve. |

**Allocation panel in detail** (⚙️ `ticket-allocation.service.ts`):
- Distance tabs **≤10 / ≤25 / ≤50 km**. The smallest ring with an eligible partner is picked automatically.
- ⚙️ **How candidates are found:**
  - A PostGIS query over 🗄️ `partner_coverage`: same pincode, or within 50 km (`ST_DWithin`).
  - Sorted by distance, then rating.
- **Each candidate card shows:**
  - Name, tier
  - Pincode match or "In coverage"
  - Distance
  - Verified engineer count
  - Rating (or "New")
  - Load meter (open jobs / maximum)
- "Show partners who can't take it" lists ineligible partners with **reason chips**: `NOT_APPROVED`, `NOT_ACTIVE`, `DOCUMENTS_INVALID`, `NO_SERVICE_FOR_PRODUCT`, `OUTSIDE_SERVICE_RADIUS`, `AT_CAPACITY`, `NO_VERIFIED_ENGINEER`, `BLOCKED_FOR_CUSTOMER`.
- `expectedVersion` blocks two admins from allocating the same ticket at once. The second one gets `409 CONCURRENT_UPDATE`.
- **Demo data:** for a site in Chennai (for example pincode 600018), **Sentinel Vision** is eligible and **Kavach Eye** shows `NO_VERIFIED_ENGINEER`.

**Read-only sections:**
- **Field visit card:** GPS check-in distance in metres, completion OTP status and attempts, hold reason, work notes, before/after photos, how it was completed (customer OTP or admin override)
- **Quotes**, and the **Rating** (or "closed automatically 72 h after completion")
- **Problem reported:** description, the System down / Security risk / Devices affected answers, preferred visit, customer photos (signed links)
- **Timeline:** internal entries are marked "Internal"; customers never see these
- Partner card, customer card (call/email links), site card (OpenStreetMap link), "Rate card accepted"

> **Tanglish:** Idhu thaan admin-oda mukkiyamaana screen. "Allocate partner" click panna, 10/25/50 km-kulla irukura partners list varum. Ovvoru partner-kum distance, rating, evlo jobs already irukku, verified engineers evlo per, ellam theriyum. Eligible illaadha partner-ku kaaranam chip-aa varum (eg. "No verified engineer"). Admin thaan manual-aa partner-a select pannuvaanga, auto-dispatch illa. Customer OTP kudukka mudiyalana, "Complete without OTP" (reason kandippaa venum) vechu admin complete pannalaam. Ellaa action-um audit log-la record aagum.

---

#### `/complaints`

- Tabs: **Unresolved** (default) / New / Acknowledged / Resolved / All, plus an **Overdue** toggle.
- 🔌 `GET /admin/complaints?status&overdue&page`
- Columns: Request, Complaint, Customer / partner, Status, Due ("Acknowledge by" / "Resolve by"; red when overdue).
- **Targets:** acknowledge within **48 h**, resolve within **7 days** (configurable in `complaint_rules`).
- Acknowledge and Resolve are done on the request detail page, not here.

> **Tanglish:** Customer complaint pannina inga varum. 48 mani nerathukkulla acknowledge pannanum, 7 naal-kulla resolve pannanum. Late aana red-aa kaattum.

---

#### `/partners`: Partner list

- Status pills: All / Pending Review / Info Requested / Approved / Suspended / Rejected. 🔌 `GET /admin/partners?status=`
- Search "company, GST, city, pincode" (filters in the browser).
- Columns: Organization (name, GST, PAN) · Primary contact · Location / radius · Categories & team (products, tier, open jobs / max) · Status (+ "Docs expired / invalid", rejection reason) · Action.
- **Approve** (needs partner:approve):
  - Dialog: Tier **A / B / C** + Max open tickets (defaults from `GET /admin/partner-tiers`).
  - 🔌 `POST /admin/partners/{id}/approve`. Allowed only from PENDING_REVIEW or INFO_REQUESTED.
- **Reject:** reason of at least 5 characters. 🔌 `POST .../reject`. Also kills the partner's sessions.
- **"Create Partner (Auto-Approved)":**
  - Same fields as self-registration, plus tier, max tickets, radius and team size.
  - 🔌 `POST /admin/partners`. The partner is approved immediately and the owner can log in.

#### `/partners/[id]`: Partner dossier

- **Header buttons by status:**
  - Approve / Reject (pending)
  - **Suspend** (approved; reason of at least 5 characters; revokes sessions)
  - **Reactivate** (suspended)
- **Tier & Quota:** "Save Tier Assignment" (tier:assign). 🔌 `PUT .../tier`
- **KYB checks:** "Run KYB Checks". 🔌 `POST .../kyb/run`
  - Result per check: PASSED / MANUAL_REVIEW / PENDING / FAILED.
  - ⚙️ This is a **sandbox** provider: GST and PAN are checked by format only; MCA and UDYAM always pass.
  - KYB **never auto-rejects**; a human decides.
- **Documents:** each row shows virus scan status (CLEAN / PENDING / QUARANTINED) and expiry.
  - **View** opens a 5-minute signed S3 link.
  - **Approve / Reject** (reason). Approving is allowed only if the scan is CLEAN.
- **Financial Review** (financial:view):
  - "Load Financial Record (Logs Audit)" shows the bank details **masked**; every view is audited.
  - Approve / Reject financials (financial:review).
- **Also on the page:** coverage areas, field engineers, a Q&A thread with **Request Info** (🔌 `POST .../request-info`; the partner replies from `/apply`), and status history.

> **Tanglish:** Partner approve panra process inga thaan. Partner documents paakkalaam (virus scan CLEAN-aa irundha mattum approve pannalaam), KYB check run pannalaam (ippo sandbox thaan, real GST verification illa), bank details paakkalaam (masked-aa thaan varum, paakkuradhe audit log-la record aagum). Doubt irundha "Request Info" vechu partner-kitta kelvi kekkalaam. Approve pannum podhu Tier (A/B/C), max open tickets set pannanum.

---

#### `/engineers`: Engineer verification

- Tabs: **PENDING** (default) / VERIFIED / REJECTED / SUSPENDED / ALL. 🔌 `GET /admin/engineers?status=`
- Columns: Engineer + AXE ID, Partner, Skills, KYC hint (`XXXX-XXXX-last4`, document count), Status.
- Actions: **Verify** / **Reject** (reason of at least 3 characters) / **Suspend**. 🔌 `POST /admin/engineers/{id}/verify {decision}`.
- ⚙️ Only VERIFIED + active engineers can be assigned to jobs and can do field actions.

> **Tanglish:** Partner add panna engineer-a AnexSECURE admin verify pannina thaan, andha engineer job-ku assign aaga mudiyum. Aadhaar full number store panna maattom, last 4 digit mattum thaan.

---

#### `/users`: Users & Access (Super Admin)

- 🔌 `GET /admin/users?page&limit`. Columns: User, Type / Role, MFA On/Off, **Epoch** (session counter), Status.
- **Suspend** (two-step confirm). 🔌 `POST /admin/users/{id}/suspend`
  - ⚙️ Sets SUSPENDED, bumps sessionEpoch and revokes all sessions, so the user is logged out everywhere.
  - You can't suspend yourself.
- **Reactivate** clears the lock.
- **Not built:** creating a user or changing roles from the UI or API. Admin users come only from the seed.

#### `/audit`: Audit Chain (Super Admin)

- 🔌 `GET /admin/audit-logs?page&limit&action`. Filter by action (e.g. `LOGIN`, `PARTNER`); page size 10/20/50/100.
- Columns: #, Action, Actor, Entity, **Row Hash** (first 14 characters), Timestamp (IST).
- **"Verify Integrity"** 🔌 `GET /admin/audit-logs/verify` re-computes the SHA-256 chain (first 1000 rows). Shows **"Chain Valid (N)"** or **"Chain Broken"**.
- ⚙️🗄️ **How it works:**
  - Each audit row stores `prevHash` + `rowHash = SHA-256(prevHash + row data)`, like a blockchain.
  - A **DB trigger blocks UPDATE and DELETE** on `audit_logs`, so it's append-only.
  - If anyone edits a row directly in the DB, the chain check breaks.

> **Tanglish:** Ellaa mukkiya action-um (login, approve, allocate, cancel, settings change) audit log-la pogum. Ovvoru row-um munnaadi row-oda hash-oda link aagirukkum (blockchain maadhiri). DB-la yaaraavadhu row-a maathina "Verify Integrity" click panna "Chain Broken" nu kaattum. DB trigger irukkaradhaala update/delete pannave mudiyaadhu.

---

#### `/scorecards`: Partner scorecards (Phase 5)

- 🔌 `GET /admin/partner-scorecards?band=&q=`. Band pills: All / **TOP / GOOD / WATCH / ACTION / NEW**.
- Columns: Partner, Score badge, Completed, On time, Rating, First-visit fix, Complaints (rate), Returned / moved.
- **"Recalculate now"** (reports:export) 🔌 `POST .../recompute`. Otherwise it is computed automatically once per day (an hourly check).
- ⚙️ **Formula** (`ops/scorecard.service.ts`, last 90 days):

| Metric | Weight | Calculation |
|---|---|---|
| On time | 30 | reached on time ÷ reached |
| Rating | 25 | (avg − 1) ÷ 4 |
| First-visit fix | 15 | completed without ON_HOLD ÷ completed |
| Complaints | 15 | 1 − complaint rate |
| Moves (returned / reallocated) | 15 | 1 − move rate |

- Score 0–100.
- Bands: **TOP ≥80, GOOD ≥60, WATCH ≥40, ACTION <40**. **NEW** = fewer than 10 completed jobs.
- A metric with no data is dropped and its weight is spread across the others.
- Weights and thresholds are editable in Settings → Operations → Rules.
- Empty state: "Not calculated yet… use Recalculate now". In the fresh demo DB every partner will be **NEW**.

> **Tanglish:** Partner performance-ku 0 to 100 score. On-time reach (30%), rating (25%), first visit-laye fix pannaradhu (15%), complaints kammi (15%), ticket return/move kammi (15%), ivai ellam serthu score varum. 80+ na TOP, 60+ GOOD, 40+ WATCH, keezha na ACTION. 10 jobs-ku keezha irundha NEW. Daily auto-calculate aagum. Demo DB-la ellaarum NEW-aa thaan kaattuvaanga.

---

#### `/reports`: Reports (Phase 5)

| Tab | 🔌 API | What it shows |
|---|---|---|
| **Overview** | `GET /admin/dashboard/summary?days=7/30/90` | Raised, Completed, **Completed within SLA %**, avg time to complete, avg rating, complaints, cancelled; a bar chart of raised vs completed per day; tables by priority and by state |
| **Coverage gaps** | `GET /admin/dashboard/coverage-gaps?days=` | Map + "Uncovered pincodes" (demand with no partner covering it, with the nearest partner within 100 km) |
| **Exports** | `POST /admin/reports`, `GET /admin/reports`, `GET /admin/reports/{id}/download` | Choose type (**TICKETS / SLA / COMPLAINTS / PARTNER_SCORECARDS**), from/to dates, **Excel (.xlsx) or CSV**, then Create. |

**How an export runs:**
- ⚙️ The job runs **in the background**: QUEUED → RUNNING → DONE / FAILED. The list refreshes every 3 s while a job is running.
- Limits: up to 100,000 rows and a date range under 366 days.
- The file is saved to the S3 exports bucket; the download link is valid for 5 minutes.
- Every download is audited.
- The CSV export guards against Excel formula injection.

> **Tanglish:** Overview tab-la 7/30/90 naal summary: evlo ticket vandhuchu, evlo complete aachu, SLA-kulla evlo percentage, average rating. Coverage gaps tab-la partner illaadha pincodes theriyum. Business expand panna idhu useful. Exports tab-la Excel/CSV download pannalaam. Background-la generate aagum (S3 LocalStack venum: `pnpm infra:up:s3`).

---

#### `/settings`: Policy Settings

- **Appearance:** System / Light / Dark (saved in localStorage). **Navigation:** Sidebar or Floating Dock (resets on reload).
- **"Platform Policy Configuration":**
  - Each setting key is shown as a JSON box; edit it, then **Save Policy** (settings:write = Super Admin only).
  - 🔌 `PUT /admin/settings/{key}`. Bad JSON shows "Invalid JSON payload". A save writes an audit entry.
- A card links to **Settings → Operations**.

#### `/settings/operations`: Operations settings (Phase 5)

🔌 `GET /admin/ops-settings`. Only Super Admin can edit; others see "only Super Admin can change these".

| Tab | What you edit | Rules |
|---|---|---|
| **SLA** | For each priority: Assign / Reach / Complete / Reminder / Escalate minutes; clock 24×7 or business hours | Minimum 5; must satisfy assign ≤ reach ≤ complete and reminder < escalate; version check; applies to **new** tickets only |
| **Rules** | ops_rules, complaint_rules, ticket_rules (auto-close 12–720 h), scorecard_rules | Scorecard weights must add up to 100 |
| **Holidays** | Date, name, state code (blank = national) | Used by the business-hours SLA clock |
| **Tiers** | Max open requests, max radius, allocation weight, minimum engineers | |
| **Templates** | Email/SMS subject + text (SMS up to 480 characters), DLT template ID | |

**Seeded SLA policies (minutes from ticket creation):**

| Priority | Assign | Reach | Complete | Clock |
|---|---|---|---|---|
| CRITICAL | 60 | 240 | 480 | 24×7 |
| HIGH | 120 | 480 | 1440 | 24×7 |
| NORMAL | 240 | 1440 | 2880 | Business hours (Mon–Sat 08:00–20:00 IST, minus holidays) |
| LOW | 480 | 2880 | 4320 | Business hours |

> **Tanglish:** SLA time limits, holidays (Pongal maadhiri state holidays-um), tier limits, email/SMS templates ellam inga thaan maathuvom. Code maatha thevai illa. CRITICAL ticket-ku 1 mani nerathula partner assign aaganum, 4 mani nerathula engineer site-ku reach aaganum, 8 mani nerathula complete aaganum, 24×7 clock. NORMAL/LOW-ku business hours mattum thaan count aagum. Ticket ON_HOLD-la irundha SLA clock pause aagum.

---

#### `/partner`: Partner Desk (partner login)

- 🔌 `GET /partner/me/dossier`. The header shows "Verified Authorized Service Partner" and a "Tenant Isolation: RLS Active" chip. An alert appears for documents expiring within 30 days.

| Tab | What you can do | 🔌 API |
|---|---|---|
| **Overview** | Status, tier, capacity (open / max), coverage stats, product cards, **"Your performance score"** (Phase 5 scorecard) | `GET /partner/me/scorecard` (404 `SCORECARD_NOT_READY` until computed) |
| **Coverage Areas** | Add pincode + radius 10/25/50 km + label; delete; pincode search | `POST/DELETE /partner/me/coverage`, `GET /geo/pincodes?q=` |
| **Field Engineers** | **Add Field Engineer:** Full Name*, Employee Code, Mobile*, Work Email, Aadhaar last 4, initial password, Skills*; upload engineer documents | `POST /partner/me/engineers` creates an ENGINEER user with ID `AXE-xxxxxxxx`, status PENDING (an admin must verify) |
| **Documents & Renewals** | Upload type + expiry + file (PDF/JPEG/PNG/WebP, 10 MB) | presign, then upload to S3, then confirm (virus and file-type check) |

**Not built:** a screen to edit the partner's product services (the API `PUT /partner/me/services` exists).

#### `/partner/requests` and `/partner/requests/[id]` ⚠️ blocked by the bug in section 0

What the code does once the `scope="PARTNER"` fix is in:
- **List:** filters Active / Needs engineer / Engineer assigned / Done / All. 🔌 `GET /partner/me/tickets`. Live updates.
- **Detail:**
  - **Assign engineer:** pick an engineer. Engineers without the needed skill are disabled; each shows active jobs. 🔌 `POST /partner/me/tickets/{id}/assign-engineer {engineerId, expectedVersion}`. ALLOCATED → **ENGINEER_ASSIGNED**.
  - **Change engineer:** reason required. Refused while the engineer is on site (put the job on hold first).
  - **Return to AnexSECURE:** reason required. Ticket goes back to **ADMIN_TRIAGE**.
  - The customer card says "Introduce yourselves as the AnexSECURE service team…" (white-label).

> **Tanglish:** Partner login pannina Partner Desk varum. Coverage pincodes add pannalaam, engineers add pannalaam (admin verify pannina thaan job-ku use pannalaam), documents upload pannalaam. Admin allocate panna ticket-a engineer-ku assign panra page (`/partner/requests`) code-la irukku, aana `scope` bug-aala partner-ku open aagala. Fix pannina idhu work aagum.

---

#### `/apply`: Partner onboarding / KYB (public, for registered-but-not-approved partners)

1. Sign in with business email + password. 🔌 `POST /partner-onboarding/session` returns a separate **4-hour onboarding token** (not a normal session).
2. **Step 1, Company:** profile. 🔌 `PATCH /partner-onboarding/profile`
3. **Step 2, Documents:** GST certificate, PAN, incorporation, bank proof, address proof, financial statement, insurance, other. Each is uploaded, then virus- and type-checked.
4. **Step 3, Financials:**
   - Bank name, holder, account no (8–20 digits), IFSC (`ABCD0XXXXXX`), turnover, net worth, consent.
   - 🗄️ Stored **AES-256-GCM encrypted**; only the last 4 digits and the IFSC prefix are kept in plain text.
5. **Step 4, Coverage:** product lines + coverage pincodes. Note: "experience years" is hard-coded to 2.
6. **"Submit Dossier & Run KYB"** 🔌 `POST /partner-onboarding/submit` sets status **PENDING_REVIEW** and runs the sandbox KYB.
7. If the admin clicked "Request Info", the partner replies here; the button becomes **"Resubmit for Admin Review"**.

> **Tanglish:** Pudhu partner register pannina udane login panna mudiyaadhu. `/apply`-la company details, documents, bank details, coverage ellam fill panni submit pannanum. Bank details encrypt aagi thaan DB-la save aagum. Admin approve pannina apparam thaan Partner Desk login work aagum.

---

### 4B. Support & Field Portal (http://localhost:3000)

The portal shows only **AnexGATE / AnexSECURE** branding. A customer never sees a partner company's name (white-label rule, enforced by e2e tests).

#### `/welcome`: Public overview (marketing page)

A hero section and feature sections, with Sign in / Create account / Engineer sign in buttons. The `?tab=` part of those links is ignored, because both roles use the same login.

#### `/login` and `/` (logged out): see section 2.3

**"Create account"** (customer self-registration) 🔌 `POST /auth/register/customer`:
- Account type: Individual/Home or Business/Enterprise. Business needs a company name; GSTIN is optional.
- Full name*, preferred language (English + 22 Indian languages)
- Mobile* + inline **OTP** button + 6-digit code*
- Email (optional), password (optional; only for email login, and it needs an email)
- Pincode* (auto-fills city and state), address*, city*, state*
- DPDP Act 2023 consent

On success the user is logged in immediately.

#### `/dashboard`

- **Customer view:**
  - "Hi {first name}, how can we help?"
  - **Raise a request** button. If the customer has no site yet, it first goes to `/sites?new=1&next=/requests/new`.
  - **My requests** button.
  - Stats: open requests, sites, devices.
  - Recent requests (5), your sites (4), product tiles.
- **Engineer view:** greeting card plus **"Open my jobs"**.
- **Both:** pincode coverage search (🔌 `GET /geo/pincodes?q=`).

#### `/sites`: Sites & devices (customer)

- **Add site** form (🔌 `POST /customers/me/sites`):

| Field | Rule / sample |
|---|---|
| Site name* | 2–80 characters, e.g. `Teynampet Office` |
| Pincode* | 6 digits, e.g. `600018`. Fills city, district, state and the map pin. 🔌 Looks up `geo.pincodes`; otherwise India Post API + OpenStreetMap geocoding, then caches it. |
| Address* | 5–300 characters, e.g. `12, Anna Salai, Teynampet` |
| Landmark | optional |
| City*, State* | auto-filled |
| **Exact location*** | From the pincode, **"Use my current location"** (browser GPS), or place / drag the pin on the map |
| Site contact | optional name + Indian mobile (up to 5 contacts) |
| Make default | checkbox. The first site is always the default. |

- **Limits:** 50 sites, 5 contacts per site, 500 devices.
- **Remove site** archives it (past requests stay). Blocked while the site has open requests (`409 SITE_HAS_OPEN_REQUESTS`).
- **Add device:**
  - Site* + Device type* (from the catalog); optional brand, quantity (1–500), model, serial no, installed on, warranty till, notes.
  - 🔌 `POST /customers/me/devices`.

> **Tanglish:** Ticket raise panna munnaadi customer site add pannanum. Pincode podda city/state auto fill aagum. Map pin kandippaa venum, yen na engineer site-ku vandhaana nu GPS check panna idhu thaan base. Demo tip: "Use my current location" vechu pin podunga. Apparam engineer check-in pannum podhu same laptop location 300 m-kulla irukkum.

#### `/requests/new`: Raise a service request (5-step wizard)

| Step | What to do | Sample demo input | Validation messages |
|---|---|---|---|
| 1. **Site** | Choose a site card (default pre-selected); optional "Which device?" | Teynampet Office | "Choose the site that needs service" |
| 2. **Problem** | Product line (CCTV / Intrusion Alarm / Access Control / Fire Alarm, from `GET /catalog`), then the closest problem chip, then a description (10–2000 characters) | CCTV → "DVR/NVR not recording" → "Recorder stopped saving footage since yesterday night, 8 cameras." | "Choose what needs service", "Choose the closest problem", "Describe the problem in at least 10 characters" |
| 3. **Urgency** | Is the whole system down? Y/N · Safety/security risk now? Y/N · How many devices affected (1–500) | Yes / No / 8 | "Please answer", "Enter a number from 1 to 500" |
| 4. **Visit time** | Preferred date (today to +30 days) and slot (Morning / Afternoon / Evening / Anytime) | Tomorrow, Morning | "Pick a date within the next N days" |
| 5. **Review** | Summary with Edit links, priority chip, **rate card** for that product (e.g. CCTV site visit ₹499), **"I accept the rate card"** checkbox (required), optional photos (up to 5, JPG/PNG/WebP, 10 MB each) | tick + 1 photo | "Please accept the rate card to continue" |

**Priority logic** (🖥️ shown live, ⚙️ re-calculated on the server):
- Start from the issue's default priority (e.g. "DVR/NVR not recording" = HIGH). The answers can only **raise** it:
  - System down **and** security risk → **CRITICAL**
  - Either one → at least **HIGH**
  - 10 or more devices → at least **NORMAL**

**Submit = "Raise request":**
1. 🔌 `POST /tickets` with header `Idempotency-Key: web-<uuid>`, so a double click can't create two tickets.
2. ⚙️ Inside one DB transaction:
   - Creates the ticket number `AS-YYYY-NNNNNN` (DB sequence).
   - Copies the site's pincode and GPS onto the ticket.
   - Saves a **rate card snapshot** (the price can't change later).
   - Sets the SLA due times.
   - Status goes CREATED → **ADMIN_TRIAGE**.
   - Writes a `ticket_events` row and an `outbox_events` row.
3. Photos: 🔌 presign, then direct upload to S3, then confirm (the server checks magic bytes and runs a virus scan).
4. 🖥️ Redirects to `/requests/{id}?created=1` with the banner "Request raised — reference AS-2026-…".
5. ⚙️ In the background, the outbox worker sends the customer an email ("request received"; check Mailpit) and pushes a live event to the admin queue.

> **Tanglish:** 5 step form. Site, problem, urgency, visit time, review. Urgency answers vechu priority automatic-aa maarum (system down + security risk na CRITICAL). Rate card accept pannaama submit panna mudiyaadhu. Price snapshot ticket-la save aagum, adhanaala apparam rate maarinaalum customer-ku andha pazhaya rate thaan. Idempotency-Key irukkaradhaala double-click pannaalum oru ticket thaan create aagum. Submit aana udane ticket admin queue-ku (ADMIN_TRIAGE) pogum, admin screen-la live-aa theriyum.

#### `/requests`: My requests (customer)

Tabs Open / Closed / All, 10 per page. 🔌 `GET /tickets/my`. Each row: product icon, issue, ticket no, site, preferred slot, last update, status, priority.

#### `/requests/[id]`: Request detail (customer)

- **6-stage progress bar** (white-labelled names):
  1. Received
  2. Under review
  3. Engineer assigned
  4. On the way
  5. Work in progress
  6. Completed
- **Cards that appear depending on the stage:**

| Card | When | Action | 🔌 API |
|---|---|---|---|
| **Cancel request** | Only in CREATED / ADMIN_TRIAGE (the server sends `canCancel`) | Reason (5–500) | `POST /tickets/{id}/cancel` |
| **Quote approval** "Your approval needed for extra work" | Engineer sent a quote | Approve / Decline (reason) | `.../quotes/{qid}/approve`, `/reject` |
| **Completion code** | Status PENDING_CONFIRMATION | Enter the 6-digit code from the email/SMS ("N attempts left") | `POST /tickets/{id}/confirm-completion` |
| **Rating** | Status COMPLETED | 1–5 stars + comment (up to 1000) | `POST /tickets/{id}/rate`, which **closes** the ticket |
| **Raise a complaint** | From engineer-assigned until 7 days after close | Category (Quality / Behaviour / Billing / Damage / Privacy / Other) + "What happened?" (20–2000) | `POST /tickets/{id}/complaints` |

- **Also shown:**
  - Updates timeline (internal events hidden)
  - **"Your engineer":** first name + AnexSECURE engineer ID only
  - Details, your photos (+ add more while in triage), engineer's before/after photos, the rate card you accepted
- Live: refetches automatically when a WebSocket event arrives.

> **Tanglish:** Customer ticket progress-a 6 stage bar-la paappaanga. Engineer quote anuppina approve/decline pannalaam. Work mudinjadhum email-la 6-digit code varum. Adha engineer-kitta sollalaam, illana ingaye type pannalaam. Apparam rating kudutha ticket CLOSED aagum. Rating kudukkalana 72 mani nerathula auto close aagum. Engineer peyar (first name), AXE ID mattum thaan kaattuvom. Partner company peyar engayum varaadhu.

#### `/profile` (customer)

Phone and account type are read-only. Editable: full name, email, preferred language, company/GSTIN (business), billing address. 🔌 `PATCH /customers/me`. A duplicate email gives `409 EMAIL_IN_USE`.

---

#### `/jobs`: My jobs (engineer)

- Tabs Active / Done / All. 🔌 `GET /engineer/me/jobs`
- Each card: ticket no, status, priority, **SLA chip**, issue, site / city / pincode, visit date and slot, "Updated X ago".
- **Offline:** if there's no signal, it shows jobs saved on the phone, with the banner "No signal…".

#### `/jobs/[id]`: Job execution (engineer)

Only the buttons the server allows (`job.actions`) are shown. Step by step:

| Status | Engineer clicks | What's checked (⚙️) | New status |
|---|---|---|---|
| ENGINEER_ASSIGNED | **Start travel** (+ Directions link to Google Maps) | Engineer verified and active; partner active | ON_THE_WAY |
| ON_THE_WAY | **"I've reached — check in"** (uses the browser GPS) | GPS accuracy ≤200 m (`GPS_INACCURATE`) and distance to the site pin **≤300 m** (`GPS_TOO_FAR`) | REACHED |
| REACHED | **Take photo** (before) → **Start work** | At least 1 BEFORE photo (`BEFORE_PHOTO_REQUIRED`) | IN_PROGRESS |
| IN_PROGRESS | (optional) **New quote** → lines (Part / Labour / Rate-card item, qty, ₹) → Send to customer | Only one pending quote at a time | (stays) |
| REACHED / IN_PROGRESS | **Put on hold**: reason (Parts required / Revisit / Customer absent / Site not accessible / Other) + note, e.g. "Need an 8-port PoE switch; back tomorrow 11 AM" | SLA clock pauses | ON_HOLD |
| ON_HOLD | **Resume — I'm on the way** | SLA due times pushed back by the paused time | ON_THE_WAY (new GPS check) |
| IN_PROGRESS | **Take photo** (after) → **Finish work**: "Work done" notes (10–2000; the customer sees these) → **Send completion code** | At least 1 AFTER photo; no pending quote (`QUOTE_PENDING`) | PENDING_CONFIRMATION. The customer gets a 6-digit code (24 h validity). In dev the screen also shows "Dev preview… customer code XXXXXX". |
| PENDING_CONFIRMATION | Type the **customer's code** → confirm (or **Resend**, after 60 s) | 5 wrong tries → locked (`423 OTP_LOCKED`); then an admin must use override | COMPLETED |

**Other cards:**
- **Work note** (internal; the customer never sees it)
- Customer & site (tap to call, Open in Maps, site contacts)
- Problem + customer photos
- History

**Offline mode (Phase 4f):**
- When there's no signal, actions (start travel, reached, hold, photos, notes…) are saved in the phone's **IndexedDB**.
- The screen shows the expected result at once.
- When the signal returns, it syncs in order: automatically when back online, every 20 s, or with **Sync now**.
- ⚙️ Each queued action has an **Idempotency-Key** plus `expectedFrom` (the status it was done from).
  - A retry never applies twice.
  - If the admin changed the ticket meanwhile, the server returns `409 STALE_ACTION` and the UI shows "Not applied: …". Any note in the action is still saved.
- The completion code and quotes need to be **online**.

> **Tanglish:** Engineer flow: Start travel → site-la "Reached" (GPS 300 m-kulla irukkanum) → before photo → Start work → (thevaina quote anuppalaam, parts venumna hold pannalaam) → after photo + work notes → "Send completion code" → customer-kitta code vaangi type pannina COMPLETED. Signal illaadha building-la kooda work pannalaam: actions phone-la save aagi, signal vandha udane sync aagum. Same action rendu thadava apply aagaadhu (Idempotency-Key). Demo tip: GPS check fail aana (laptop-la accuracy kammiyaa irukkalaam), Chrome DevTools → More tools → Sensors → Location-la site-oda lat/long custom-aa set pannunga.

---

## 5. End-to-end workflows

### Before any demo: use separate browser sessions per role ⚠️

Both web apps talk to the same API at `localhost:4000`, and the refresh cookie `at_refresh` belongs to that API host. Browsers don't separate cookies by port. So if the customer and the admin log in in the **same browser profile**, they overwrite each other's session.

**Use one isolated window per role:**

| Role | Window |
|---|---|
| Customer | Chrome normal window → http://localhost:3000 |
| Admin (ops) | Chrome Incognito → http://localhost:3001 |
| Partner | Edge normal window → http://localhost:3001 (Service Partner tab) |
| Engineer | Edge InPrivate → http://localhost:3000 (or a phone on the same Wi-Fi, using the laptop's IP) |

> **Tanglish:** Ella app-um same API (localhost:4000) cookie-a share pannum. Adhanaala oru browser-la customer, innoru tab-la admin login pannina session clash aagum. Ovvoru role-kum thani window use pannunga: Chrome, Chrome Incognito, Edge, Edge InPrivate.

---

### W1. Partner onboarding (a new service company joins)

| # | Who / where | Action | Result (🗄️ DB) |
|---|---|---|---|
| 1 | Partner → :3001 → **Service Partner** tab → **Register** (or `/?tab=PARTNER&mode=register`) | Fill the form. Sample: Company `Chennai SecureNet Pvt Ltd`, Entity PVT_LTD, GSTIN `33ABCDE1234F1Z5` (format check only), contact name, mobile `+919876500001`, email `ops@securenet.example`, strong password, pincode `600020` (city/state auto-fill), team size 5, radius 25, products CCTV | "Application Submitted!" with a Reference ID. 🗄️ `partners` row: **PENDING_REVIEW**, tier C, maxOpenTickets 0, documentsValid false. **No login session.** |
| 2 | Partner tries to log in | email + password | `403 PARTNER_PENDING_APPROVAL`, with a link to `/apply` |
| 3 | Partner → `/apply` | Sign in, then fill Company, Documents (upload GST/PAN/Incorporation/Insurance PDFs), Financials, Coverage → **Submit Dossier & Run KYB** | KYB sandbox runs. 🗄️ `verification_checks`, `partner_documents` (scan CLEAN), `partner_financials` (encrypted) |
| 4 | Admin (Super Admin or Verification Officer) → `/partners` → **Pending Review** → **Dossier** | Review documents (View → Approve), run KYB, load financials, optionally **Request Info** ("Please upload insurance policy") | If info is requested: status INFO_REQUESTED, the partner sees the question in `/apply` and resubmits |
| 5 | Admin → **Approve** | Tier **B**, Max open tickets 10 | Status **APPROVED**, audit `PARTNER_APPROVED`. The partner can now log in. |
| 6 | Partner logs in → `/partner` | Add coverage (pincode + radius), add engineers | Ready to receive allocations, **once at least one engineer is VERIFIED** |

**Shortcut:** admin → `/partners` → **Create Partner (Auto-Approved)** skips steps 1–5.

> **Tanglish:** Partner register → `/apply`-la documents, bank, coverage submit → admin documents check, KYB run, thevaina "Request Info" → Approve (tier, capacity set) → apparam thaan partner login aaga mudiyum. Admin direct-aa "Create Partner" panna udane approved.

### W2. Engineer onboarding

1. Partner → `/partner` → **Field Engineers** → **Add Field Engineer**.
   - Sample: Name `Ravi Shankar`, Mobile `+919876500002`, Aadhaar last 4 `4321`, Skills CCTV.
   - Creates an ENGINEER user with ID `AXE-xxxxxxxx`, status **PENDING**.
2. Admin → `/engineers` → **PENDING** tab → **Verify**. The status becomes VERIFIED and active.
3. Engineer → :3000 → Mobile OTP `+919876500002` → `/dashboard` → **My jobs**.

The seeded engineer `+919000000020` (Suresh Kumar) is already VERIFIED.

### W3. Main flow: customer ticket from raise to close (demo script with seed data)

**Characters:** customer Meera (`+919000000030`), admin (`admin@` or `ops@`), partner Sentinel Vision (`partner@`), engineer Suresh (`+919000000020`).

| Step | Who / where | Exactly what to do | What you should see | Status after |
|---|---|---|---|---|
| **W3.1** | Customer → :3000 → OTP login | Dashboard → **Raise a request**. It sends you to "Add a site" first, because the demo customer has no site. | Site form | — |
| **W3.2** | Customer → `/sites?new=1` | Site name `Teynampet Office`, pincode `600018`, address `12, Anna Salai, Teynampet`, click **Use my current location** (so the engineer's GPS check works on this laptop), contact name + mobile → Save | Returns to the new-request form with the site pre-selected | — |
| **W3.3** | Customer → `/requests/new` | CCTV → "DVR/NVR not recording" → description "Recorder stopped saving footage since last night, 8 cameras affected" → System down **Yes**, Security risk **No**, devices **8** → tomorrow, Morning → tick the rate card (₹499 site visit) → **Raise request** | Banner "Request raised — reference AS-2026-00000X". Progress "Under review". Mailpit (:8025) has a "request received" email. | **ADMIN_TRIAGE** (priority **HIGH**) |
| **W3.4** | Admin → :3001 → `/requests` | The new ticket appears **live** (LIVE chip), badge +1 → open it → **Allocate partner** | Ring ≤10 km: **Sentinel Vision** eligible (pincode near T Nagar, 1 verified CCTV engineer). Tick "show ineligible": **Kavach Eye — NO_VERIFIED_ENGINEER**. Click **Allocate** → note "Priority HIGH, please assign today" | **ALLOCATED** |
| **W3.5** | Partner → :3001 Service Partner tab (`partner@`) | ⚠️ `/partner/requests` is blocked (bug). Either **(a)** apply the 2-line `scope="PARTNER"` fix, then Service Requests → "Needs engineer" → open → pick **Suresh Kumar** → Assign; or **(b)** use Swagger (see the box below) | — | **ENGINEER_ASSIGNED** |
| **W3.6** | Engineer → :3000 → OTP `+919000000020` | Pop-up "New job assigned to you" → **My jobs** → open the job → **Start travel** | Customer page shows "On the way"; the customer sees engineer "Suresh", AXE-DEMO0001 | **ON_THE_WAY** |
| **W3.7** | Engineer | **I've reached — check in** (allow location) | Distance in metres shows on the admin field-visit card | **REACHED** |
| **W3.8** | Engineer | **Take photo** (before, any JPG) → **Start work** | — | **IN_PROGRESS** |
| **W3.9** | Engineer | Take an after photo → **Finish work** → work notes "Replaced faulty HDD cable, recording verified on all 8 channels" → **Send completion code** | "Customer got a 6-digit code…" plus a dev preview of the code. Email in Mailpit. | **PENDING_CONFIRMATION** |
| **W3.10** | Customer (or engineer types the code the customer reads out) | Customer → request → completion card → enter the code | "Service completed on …" | **COMPLETED** |
| **W3.11** | Customer | Rate **5 stars**, comment "Quick and clean work" | "Thanks for rating our service". Partner's `rating_avg` is recomputed. | **CLOSED** (closeReason RATED) |
| **W3.12** | Admin | `/audit` → Verify Integrity; `/control-centre`; `/reports` Overview | Every step is in the audit chain and the counters update | — |

**Swagger workaround for W3.5 (until the bug is fixed):**
1. Open http://localhost:4000/api/docs.
2. Call `POST /api/v1/auth/login` with body `{"identifier":"partner@anexticket.local","password":"AnexTicket@2027!","portal":"PARTNER"}`. Copy the access token from the response.
3. Click **Authorize** and paste the token.
4. Call `GET /api/v1/partner/me/engineers` and copy Suresh's engineer `id`.
5. Call `POST /api/v1/partner/me/tickets/{ticketId}/assign-engineer` with body `{"engineerId":"<id>"}`. The `ticketId` is the id in the admin URL `/requests/{id}`.

> **Tanglish:** Idhu thaan main demo. Customer site add panni ticket raise pannuvaanga → admin queue-la live-aa varum → admin Sentinel Vision-a allocate pannuvaanga (Kavach Eye-ku "no verified engineer" nu kaattum, idhu demo-la nalla point) → partner Suresh-a assign pannuvaanga (bug fix illana Swagger vazhiya) → Suresh: start travel → reached (GPS) → before photo → start work → after photo + notes → completion code anuppuvaar → customer code type panni 5 star kudutha CLOSED. Ovvoru step-um customer screen-la live-aa update aagum, ellam audit log-la irukkum.

### W4. Extra-work quote

1. Engineer (IN_PROGRESS) → **New quote**:
   - Lines: Rate-card item `CCTV_CAMERA_POINT` qty 1, Part "2 TB surveillance HDD" qty 1 ₹4,500
   - Note "Old HDD has bad sectors"
   - **Send to customer**
2. Customer sees "Your approval needed for extra work" with lines and a total including GST → **Approve** (or **Decline** with a reason).
3. While the quote is pending, the engineer **cannot Finish work** (`QUOTE_PENDING`). The engineer can **Withdraw quote**.

⚙️ Rate-card lines are priced from the ticket's snapshot, so the engineer can't change the agreed price. Only one pending quote is allowed per ticket (enforced by a DB partial unique index).

### W5. On hold and resume (parts needed)

1. Engineer (REACHED or IN_PROGRESS) → **Put on hold** → reason "Parts required" + note.
   - Status ON_HOLD.
   - ⚙️ The SLA clock pauses; on resume the due times are pushed back by the paused time.
   - The customer sees "Scheduled follow-up visit planned".
2. Next day → **Resume — I'm on the way** → ON_THE_WAY → a new GPS check-in.
3. In Control Centre, a ticket on hold for more than 24 h shows up as `ON_HOLD_LONG`.
4. A hold lowers the partner's "first-visit fix" score.

### W6. Customer complaint

1. Customer → request (any time from engineer-assigned until 7 days after close) → **Raise a complaint** → category "Behaviour" + "Engineer arrived 3 hours late and did not inform" (20+ characters).
2. ⚙️ The ticket is marked `is_disputed=true`, which **blocks the 72 h auto-close**. The partner sees only a "Disputed" flag, never the text.
3. Admin → `/complaints` (Unresolved) → open the request → **Acknowledge** (due in 48 h) → **Resolve** with a resolution (due in 7 days). The dispute flag is cleared.
4. Only one unresolved complaint is allowed per ticket. Overdue complaints show in red and in Control Centre.

### W7. Re-routing: partner return, admin reallocation, change engineer

| Situation | Who | Action | Result |
|---|---|---|---|
| Partner can't serve the job | Partner | **Return to AnexSECURE** + reason (10+ characters) | Back to **ADMIN_TRIAGE**; partner capacity freed; counts as a "move" in the scorecard |
| Admin wants a different partner | Admin (allocate_partner) | **Move to another partner** + reason | Goes to the new partner; the old partner loses it live. Refused while the engineer is on site. |
| Partner wants a different engineer | Partner | **Change engineer** + reason | New engineer; the old one gets "Job moved". Refused while on site (hold first). Any pending quote is withdrawn automatically. |

### W8. Cancellation

- **Customer:** only while CREATED / ADMIN_TRIAGE, with a reason.
- **Admin** (`ticket:cancel`: Super Admin, Ops Manager): any non-final status. The **Support Agent cannot cancel** (tested).
- The engineer sees "AnexSECURE cancelled this request. Do not visit the site."

### W9. Customer can't give the OTP

- 5 wrong codes lock it (`OTP_LOCKED`). The customer sees "AnexSECURE support will call you".
- Admin → request → **Complete without OTP** + reason (10+ characters).
- Recorded as `ADMIN_OVERRIDE` in the audit log. The customer sees "confirmed by AnexSECURE support".

### W10. Engineer offline (basement, no signal)

1. Engineer opens the job once while online, so it is cached on the phone.
2. Turn off network (DevTools → Network → Offline, or airplane mode) → Start travel / Reached / take photos / add a note. The banner says "You are offline · N updates saved on this phone".
3. Back online → automatic sync, or **Sync now** → actions are applied in order.
4. If the admin changed the ticket meanwhile, that action shows "Not applied: …" and the rest continue.

### W11. Auto-close

If the customer never rates, the SLA sweeper (every 60 s) closes the ticket **72 h after COMPLETED** (`closeReason AUTO_72H`). It skips disputed tickets. The 72 h is set in `ticket_rules.closureWindowHours` (12–720).

### W12. Operations management (Phase 5)

1. Super Admin → `/settings/operations` → **SLA** → change CRITICAL "Assign" from 60 to 45 → Save. A new version is saved and audited. It applies to **new** tickets only.
2. **Holidays** → add `2027-01-15`, "Mattu Pongal", `TN`. Business-hours SLAs skip that day for TN.
3. `/scorecards` → **Recalculate now**. Partners with fewer than 10 completed jobs show **NEW**.
4. `/reports` → **Exports** → TICKETS, last 30 days, Excel → Create → it moves queued → running → done → **Download**. Needs LocalStack S3.

### W13. Password reset (admin, partner, or customer with email)

1. "Forgot password?" → enter email (or mobile).
2. The response is always generic, so attackers can't tell whether the account exists.
3. The 6-digit code arrives in **Mailpit** (:8025). It is valid 10 minutes, 5 tries.
4. Enter the code + a new strong password (8+ characters with upper, lower, digit and special).
5. **All old sessions are revoked.**

---

## 6. Role-based access (from `packages/shared/src/permissions.ts`)

### 6.1 Who is who

| User type | Roles | App |
|---|---|---|
| ADMIN | **SUPER_ADMIN**, **OPERATIONS_MANAGER**, **VERIFICATION_OFFICER**, **SUPPORT_AGENT**, **MANAGEMENT_VIEWER** | Admin :3001 (2FA mandatory) |
| PARTNER_USER | **PARTNER_OWNER**, **PARTNER_MANAGER** | Admin :3001, Service Partner tab |
| ENGINEER | ENGINEER | Portal :3000 |
| CUSTOMER | CUSTOMER | Portal :3000 |

### 6.2 Feature matrix (✅ = allowed)

| Feature | Super Admin | Ops Mgr | Verification | Support | Mgmt Viewer | Partner Owner | Partner Mgr | Engineer | Customer |
|---|---|---|---|---|---|---|---|---|---|
| Command Center / dashboards | ✅ | ✅ | ✅ | ✅ | ✅ | | | | |
| View all tickets / Control Centre | ✅ | ✅ | | ✅ | ✅ | | | | |
| **Allocate / reallocate partner** | ✅ | ✅ | | | | | | | |
| Cancel ticket (admin) | ✅ | ✅ | | ❌ | | | | | own, early only |
| Complete without OTP | ✅ | ✅ | | | | | | | |
| Complaints: view | ✅ | ✅ | | ✅ | ✅ | | | | own |
| Complaints: resolve | ✅ | ✅ | | ✅ | | | | | |
| Partners: view | ✅ | ✅ | ✅ | ✅ | ✅ | own | own | | |
| Partners: approve / reject / KYB / docs | ✅ | | ✅ | | | | | | |
| Partners: suspend | ✅ | ✅ | | | | | | | |
| Financials: view / review | ✅ | | ✅ | | | own (view) | | | |
| Tier assign | ✅ | | ✅ | | | | | | |
| Verify engineers | ✅ | ✅ | ✅ | | | | | | |
| Reports: view / export | ✅ | ✅ / ✅ | ✅ / – | | ✅ / ✅ | | | | |
| Scorecards | ✅ | ✅ | ✅ | | ✅ | own | own | | |
| **Settings write** (SLA, rules, rate card…) | ✅ only | | | | | | | | |
| Users & Access, Audit chain | ✅ only | | | | | | | | |
| Manage own coverage / docs / engineers | | | | | | ✅ | engineers: view only | | |
| **Assign engineer** | | | | | | ✅ | ✅ | | |
| Field execution (travel, GPS, photos, OTP) | | | | | | | | ✅ | |
| Raise ticket, sites, devices, rate, complain | | | | ✅ (create only) | | | | | ✅ |

### 6.3 How it's enforced (layers)

1. 🖥️ **Frontend** hides menu items and buttons the user lacks (convenience only). Some admin pages (`/users`, `/audit`, `/settings`, `/partners`) only hide the menu link; the page shell still loads, but the API refuses the data.
2. ⚙️ **Backend `PermissionsGuard`** is the real gate.
   - It is **deny-by-default**: a route without a permission decorator returns `403 FORBIDDEN_POLICY_MISSING`.
   - Each route lists the permissions it needs; the user's JWT carries their permissions.
3. ⚙️ **Data scoping in queries:**
   - Partner routes always filter by the partner id in the token.
   - Engineer routes filter by the engineer's own user id.
   - Customer routes filter by the customer's own id.
4. ⚙️ **CASL** adds extra checks, e.g. financials can be viewed only by admins or the partner itself.
5. 🗄️ **PostgreSQL RLS policies** exist on partner tables and are tested in e2e. **At runtime the app does not switch on RLS** (see section 11). Isolation in the running app comes from layer 3.

> **Tanglish:** 9 roles irukku. Super Admin ellaam pannalaam; settings maatharadhu, users, audit, ivai Super Admin mattum thaan. Ops Manager: partner allocate, cancel, override. Verification Officer: partner approve, documents, financials. Support Agent: tickets paakkalaam, complaints handle pannalaam, aana cancel panna mudiyaadhu. Management Viewer: paakka mattum, reports export pannalaam. Partner Owner: coverage, engineers, assign. Engineer: field work. Customer: ticket raise, sites, rating, complaint. Frontend menu hide pannum, aana real security backend `PermissionsGuard`-la thaan (deny-by-default). Partner A, Partner B data-va paakka mudiyaadhu, yen na ovvoru query-um token-la irukura partnerId vechu filter aagum.

---

## 7. Backend and API flow

### 7.1 Request lifecycle (every API call)

```mermaid
sequenceDiagram
  participant B as Browser (Next.js page)
  participant Q as TanStack Query hook
  participant C as api-client (http-client.ts)
  participant N as NestJS API
  participant P as PostgreSQL
  B->>Q: user clicks / page loads
  Q->>C: apiRequest('/admin/tickets?...')
  C->>N: HTTPS + Authorization: Bearer <access JWT>
  N->>N: RequestId → Throttler (Valkey) → JwtAuthGuard → PermissionsGuard
  N->>N: ZodValidationPipe (body/query)
  N->>P: Service → Prisma query / transaction
  P-->>N: rows
  N-->>C: { success:true, data, meta:{requestId} }
  C-->>Q: data (on 401: refresh once + retry)
  Q-->>B: re-render (cached 30 s)
```

**Step by step:**
1. 🖥️ **Frontend:**
   - Pages use **hand-written TanStack Query hooks** (`apps/*/src/lib/*-hooks.ts`), which call `apiRequest` from `packages/api-client`.
   - Cache: data is fresh for 30 s; failed queries retry once, only on network or 5xx errors.
   - An Orval-generated client exists but is not used by the apps.
2. 🔌 **Transport:**
   - `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`.
   - Bearer token in the header; the refresh cookie is sent only to `/auth/*`.
   - CORS allows only :3000 and :3001.
3. ⚙️ **NestJS pipeline:**
   - helmet, pino logging (secrets redacted)
   - request-id
   - **rate limit**: 120 per minute globally; tighter limits on auth routes
   - **JWT check**: signature + session epoch from Valkey
   - **permission check**
   - **zod validation**: 422 with field details on failure
   - controller → service
4. 🗄️ **DB:**
   - Prisma ORM, with raw SQL for PostGIS distance queries.
   - Writes run in **transactions** with **optimistic locking** (a `version` column).
5. 🔌 **Response:**
   - Always an envelope: `{success, data, meta}` or `{success:false, error:{code, message, details}, requestId}`.
   - The `requestId` shown in errors helps match browser errors with API logs.

### 7.2 Write path with live updates (example: admin allocates a partner)

```mermaid
sequenceDiagram
  participant A as Admin browser
  participant API as NestJS
  participant DB as PostgreSQL
  participant W as Outbox worker (in API)
  participant R as Valkey pub/sub
  participant S as socket.io /realtime
  A->>API: POST /admin/tickets/{id}/allocate {partnerId, expectedVersion}
  API->>DB: BEGIN; check eligibility; UPDATE tickets SET status=ALLOCATED, version+1 WHERE version=expected; partner open_ticket_count+1; INSERT ticket_events; INSERT outbox_events; INSERT audit_logs; COMMIT
  API-->>A: 200 {ticket}
  W->>DB: poll outbox (every 1 s, FOR UPDATE SKIP LOCKED)
  W->>R: publish event
  R->>S: fan-out to rooms admin:tickets, partner:{id}, customer:{userId}
  S-->>A: admin.ticket.updated → page refetches
  W->>W: notifications → email (Mailpit) / SMS (skipped until DLT)
```

**Why the outbox pattern:**
- The business change and the "event to announce" are saved in **the same transaction**, so a notification is never lost or sent for a change that rolled back.
- Delivery is retried (up to 5 attempts) and de-duplicated (one per event, user and channel in 🗄️ `notification_deliveries`).
- Socket events carry only "something changed"; the page **refetches over REST**. Sensitive data never travels over the socket, and internal events never reach the customer room.

### 7.3 File upload path (photos, documents)

1. 🔌 `POST .../presign` returns an S3 presigned POST (10 minutes, max 10 MB, content type enforced).
2. 🖥️ The browser uploads **directly to S3** (LocalStack in dev). The file does not pass through the API.
3. 🔌 `POST .../confirm` → ⚙️ the API downloads the object, checks the **magic bytes** (real PDF/JPEG/PNG/WebP, not a renamed `.exe`), computes SHA-256 and runs a malware scan (dev scanner detects the EICAR test string). Infected files are quarantined and deleted.
4. Downloads use 5-minute signed URLs.

### 7.4 Background jobs (inside the API process)

| Job | Interval | Work |
|---|---|---|
| Outbox dispatcher | 1 s | Realtime + email/SMS for ticket events |
| SLA sweeper | 60 s | Breach / reminder / escalation stamps, 72 h auto-close, complaint overdue |
| Scorecard scheduler | hourly check | Today's partner scorecards |
| Report worker | 5 s | Excel/CSV export jobs |
| Document expiry | daily 3 AM | Marks partners `documentsValid=false` when a mandatory document has expired, which removes them from allocation |

### 7.5 Main DB tables (🗄️ `apps/api/prisma/schema.prisma`, 9 migrations)

| Area | Tables |
|---|---|
| Identity | users, roles, permissions, role_permissions, user_roles, sessions, otp_requests, login_attempts |
| Customers | customer_profiles, customer_sites, site_contacts, customer_devices |
| Partners | partners, partner_tiers, partner_documents, partner_services, partner_coverage, partner_financials, verification_checks, partner_status_history, partner_info_messages, partner_customer_blocks, partner_users, partner_scorecards |
| Engineers | engineers, engineer_skills, engineer_documents |
| Tickets | tickets, ticket_events, ticket_attachments, ticket_quotes, complaints |
| Master data / settings | service_categories, issue_types, device_types, brands, sla_policies, dispatch_policies, holiday_calendar, notification_templates, app_settings, rate_card_items |
| Plumbing | audit_logs (hash chain, append-only), outbox_events, idempotency_keys, webhook_events, notification_deliveries, report_jobs |
| Geo | `geo.pincodes` (PostGIS geography; raw SQL) |

> **Tanglish:** Browser-la button click → TanStack Query hook → api-client → NestJS. NestJS-la rate limit, JWT check, permission check, zod validation, ellam pass aanaa thaan service logic odum → Prisma vazhiya Postgres. Write pannum podhu oru transaction-kulla ticket update, event, outbox, audit ellam serndhu save aagum. Apparam outbox worker (ovvoru 1 second) adha eduthu WebSocket vazhiya live update anuppum, email/SMS anuppum. Idhu thaan "outbox pattern": message miss aagaadhu, duplicate aagaadhu. File upload direct-aa S3-ku pogum, apparam server adha check pannum (real image-aa, virus irukka).

---

## 8. Error handling and validation

### 8.1 Where validation happens

| Layer | How | Example |
|---|---|---|
| 🖥️ Form | Per-step checks + shared **zod schemas** from `packages/shared` (same rules as the backend) | "Describe the problem in at least 10 characters" shown under the field; Continue is blocked |
| ⚙️ API | `ZodValidationPipe` on every route | `422 VALIDATION_ERROR` with `details: [{field, message}]` |
| ⚙️ Business rules | Service code throws `AppException(code, message, status)` | `422 GPS_TOO_FAR` |
| 🗄️ DB | Unique constraints, partial unique index, triggers | duplicate email → `409 RESOURCE_CONFLICT` |

**Shared format rules:**
- Indian mobile `[6-9]XXXXXXXXX` (+91 added) or international E.164
- Pincode 6 digits
- GSTIN `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`
- PAN `ABCDE1234F`
- IFSC `ABCD0XXXXXX`
- Bank account 8–20 digits
- Strong password: 8–128 characters with upper, lower, digit and special
- Files: PDF/JPEG/PNG/WebP up to 10 MB

### 8.2 Common errors you can show in a demo

| Try this | You get |
|---|---|
| Wrong admin password 5 times | `ACCOUNT_LOCKED` for 15 minutes |
| Customer login on the admin tab | `INVALID_CREDENTIALS` (generic, on purpose) |
| Unapproved partner logs in | `PARTNER_PENDING_APPROVAL` + link to `/apply` |
| Request OTP 4 times in 15 minutes | `OTP_RATE_LIMITED` (429) |
| Wrong OTP 5 times | locked; request a new one |
| Raise a request without ticking the rate card | "Please accept the rate card to continue" |
| Description of 5 characters | "at least 10 characters" |
| Photo of 15 MB or a `.gif` | "photos must be 10 MB or smaller" / "only JPG, PNG or WebP" |
| Two admins allocate the same ticket | the second gets `CONCURRENT_UPDATE` (409) |
| Allocate to Kavach Eye (no engineer) | `PARTNER_NOT_ELIGIBLE` (422) |
| Partner at max tickets | `PARTNER_AT_CAPACITY` (409) |
| Engineer checks in 2 km away | `GPS_TOO_FAR` (422) |
| Start work with no before photo | `BEFORE_PHOTO_REQUIRED` |
| Finish while a quote is pending | `QUOTE_PENDING` |
| Wrong completion code 5 times | `OTP_LOCKED` (423) |
| Archive a site with an open request | `SITE_HAS_OPEN_REQUESTS` (409) |
| Re-send the same `Idempotency-Key` with a different body | `IDEMPOTENCY_KEY_REUSED` (409) |
| Stale offline action | `STALE_ACTION` (409); the note is kept |
| Support Agent tries to cancel | 403 (no `ticket:cancel`) |
| API down | Admin: red "API degraded" banner + Retry; portal pages show error notes; the user is **not** logged out |
| Refresh token stolen and reused | `REFRESH_TOKEN_REUSED`: the whole session family is revoked |
| Unknown route permission | `FORBIDDEN_POLICY_MISSING` (deny-by-default) |

**Unexpected errors:** a branded `error.tsx` page (both apps), themed 404 pages, and a `requestId` in the error body to find the API log line.

> **Tanglish:** Validation moonu idathula nadakkum. (1) Browser form (user-ku udane message), (2) API zod (yaaraavadhu Postman vechu direct-aa anuppinaalum block aagum), (3) DB constraints. Frontend, backend rendum same zod schema (`packages/shared`) use pannradhaala rules match aagum. Ovvoru error-kum oru clear code irukku (eg. `GPS_TOO_FAR`, `PARTNER_AT_CAPACITY`). API down aanaa admin app red banner kaattum, logout pannaadhu.

---

## 9. Real-world scenarios

**S1. Jewellery shop, CCTV down at night (CRITICAL)**
- At 11 PM, a T Nagar jewellery shop owner reports "All cameras down", system down = Yes, security risk = Yes, so the ticket is CRITICAL.
- The SLA runs 24×7: assign within 60 minutes, reach within 4 h, complete within 8 h.
- The night ops manager sees it at the top of `/requests` and in Control Centre ("Due within the hour").
- They allocate Sentinel Vision (2 km, Tier A); the partner assigns Suresh.
- If nobody allocates within 60 minutes, the sweeper stamps `SLA_BREACHED`, the red marker appears on the ops map, and the breach later lowers the partner's on-time score (if it was the reach SLA).

**S2. Factory fire panel: no partner has the skill**
- A Coimbatore plant raises "Fire alarm panel fault". The only nearby partner has no AFAS skill, so the candidate list shows `NO_SERVICE_FOR_PRODUCT`.
- Reports → **Coverage gaps** shows 641001 uncovered, with the nearest partner X km away.
- Management uses this to recruit a new partner (W1).

**S3. Engineer needs a part**
- On site, the engineer finds a dead PoE switch. They send a quote (₹4,500 part); the customer approves on their phone.
- The engineer puts the job on hold ("Parts required"), so the SLA pauses.
- Next day: resume, check in again, after photo, completion code, rating.
- The hold means it doesn't count as a "first-visit fix" in the scorecard.

**S4. Dispute**
- The customer is unhappy (behaviour complaint). The ticket is marked disputed, so auto-close is blocked.
- Support acknowledges within 48 h, talks to the partner, and resolves within 7 days.
- The complaint rate feeds the partner's scorecard; repeated issues push the partner to WATCH / ACTION.

**S5. Expired insurance document**
- A partner's insurance expires. The 3 AM job sets `documentsValid=false`.
- The partner disappears from allocation (`DOCUMENTS_INVALID`) until they upload a renewal from "Documents & Renewals" and an admin approves it.

**S6. White-label protection**
- The customer only ever sees "AnexSECURE certified engineer Suresh, AXE-DEMO0001".
- Even calling the API directly, customer ticket responses contain no `partnerId`, `partnerName`, `gstin` or partner phone. An e2e test asserts this.

> **Tanglish:** Real life-la: night 11 mani-ku jewellery shop CCTV down → CRITICAL → 1 mani nerathula assign pannanum illana SLA breach → partner score kammi aagum. Partner illaadha area-va Coverage gaps report kaattum, puthu partner recruit panna use aagum. Parts venumna quote + hold, SLA pause. Complaint vandha auto-close nikkum. Insurance expire aanaa partner automatic-aa allocation list-la irundhu poyiduvaanga. Customer-ku eppavume AnexSECURE peyar mattum thaan theriyum.

---

## 10. Technical architecture

```mermaid
flowchart LR
  subgraph Browser
    P["portal-web :3000<br/>Next.js 15 (Customer, Engineer)<br/>IndexedDB offline outbox"]
    A["admin-web :3001<br/>Next.js 15 (Admin, Partner)"]
  end
  P & A -- "REST /api/v1 + JWT" --> API["NestJS 11 API :4000<br/>guards · zod · Prisma<br/>workers: outbox, SLA, scorecard, reports"]
  P & A -- "socket.io /realtime" --> API
  P & A -- "presigned upload" --> S3[("S3 / LocalStack<br/>partner-docs, ticket-media, exports")]
  API --> PG[("PostgreSQL 17 + PostGIS 3.5")]
  API --> VK[("Valkey 8<br/>rate limit, OTP/reset codes, epoch cache, pub/sub")]
  API --> S3
  API --> SMTP["SMTP → Mailpit (dev)"]
  API -. "future" .-> DS["Python FastAPI data-service :8000<br/>(scaffold, not called yet)"]
  API --> EXT["India Post API, OpenStreetMap Nominatim,<br/>MSG91 (after DLT)"]
```

| Technology | Where | What it does in this project |
|---|---|---|
| **TypeScript** | Everywhere except the Python service | One language for frontend, backend and shared code; types catch errors at build time |
| **pnpm workspaces + Turborepo** | Root (`pnpm-workspace.yaml`, `turbo.json`) | Monorepo: `apps/*`, `packages/*`; `pnpm dev` runs all apps in parallel and caches builds |
| **Next.js 15 (App Router) + React** | `apps/portal-web`, `apps/admin-web` | Pages under `src/app/**/page.tsx`. Mostly client components; route guards run in the browser (no middleware). |
| **Tailwind + shared theme** | `packages/config/tailwind` (theme.css, preset.ts) | One colour system (navy / teal / coral); light theme, plus dark mode in the admin app only |
| **TanStack Query** | Both web apps | Server-state cache, refetch, retry; combined with socket events for live screens |
| **Leaflet** | Maps (dashboard, ops map, site pin picker) | Open-source maps, no Google Maps key needed |
| **NestJS 11** | `apps/api` | Modular monolith with 17 modules (auth, users, customers, partners, partner-onboarding, kyb, tickets, ops, rules, settings, rate-card, geo, storage, notifications, realtime, audit, health) |
| **Prisma** | `apps/api/prisma` | Schema, 9 SQL migrations, typed DB client, seed |
| **zod** | `packages/shared` | One set of validation schemas shared by the forms and the API |
| **PostgreSQL 17 + PostGIS 3.5** | Docker `anexticket-postgres` :5434 | All data; PostGIS for "partners within 10/25/50 km" (`ST_DWithin`) and pincode points; triggers for the append-only audit; RLS policies |
| **Valkey 8** (Redis fork) | Docker :6380 | Rate-limit counters, password-reset codes, session-epoch cache, realtime pub/sub across API instances |
| **socket.io** | API namespace `/realtime` | Live updates in rooms: admin, partner, customer, engineer |
| **S3 (LocalStack in dev)** | Docker :4566 | Photos, partner docs, report files; presigned upload/download |
| **Mailpit** | Docker :1025 / :8025 | Catches all dev emails (OTP copies, reset codes, ticket emails) |
| **MSG91** | `otp-delivery.provider.ts` | Indian SMS OTP provider, ready but off until DLT approval (`OTP_PROVIDER=console` now) |
| **exceljs** | API ops module | Excel report exports |
| **argon2, ES256 JWT, AES-256-GCM, HMAC, SHA-256** | API auth / crypto | Password hashing, signed tokens, encrypted bank data and TOTP secrets, hashed OTPs, audit chain |
| **Python 3 + FastAPI** | `services/data-service` | **Phase 1 scaffold only:** `/health/live` + `/internal/capabilities` (all modules disabled: OCR, pincode ETL, AI triage, photo fraud signals). Protected by an internal service JWT. **The API does not call it yet.** |
| **Docker Compose** | `infra/docker/docker-compose.local.yml` (postgres, valkey, localstack [profile s3], mailpit); `docker-compose.prod.yml` (api, data-service, portal-web, admin-web with edge/internal networks) | One command for local infra; a production-style layout ready |
| **Jest** | API unit + **91 e2e tests** across 11 specs (separate `anexticket_test` DB) | Every phase has e2e coverage: auth, RLS, onboarding, requests, realtime, allocation, assignment, field flow, quotes/SLA, reassign, offline/complaints, Phase 5 ops |
| **GitHub Actions CI** | `.github/workflows/ci.yml` | gitleaks secret scan → lint → typecheck → tests → build → e2e (with LocalStack + Mailpit) → dependency audit; Python ruff + mypy + pytest; Trivy vulnerability scan |

> **Tanglish:** Frontend Next.js (rendu app), backend NestJS (oru modular monolith, 17 modules), DB PostgreSQL + PostGIS (distance search-ku), Valkey (Redis maadhiri: rate limit, cache, live events), S3 (files), Mailpit (dev email). Ellam TypeScript, oru monorepo (pnpm + turbo). Validation rules `packages/shared`-la oru thadava ezhudhi frontend, backend rendum use pannudhu. Python FastAPI service ippo scaffold mattum thaan: OCR, AI features-ku future-la use pannuvom, ippo API adha call pannala. Docker Compose local infra-va oru command-la start pannum. CI-la secret scan, lint, typecheck, test, e2e, vulnerability scan ellam odum.

---

## 11. Built vs not built (be honest in the demo)

### ✅ Built and covered by e2e tests (Phases 1–5)
- Unified login: password + mandatory admin TOTP 2FA, mobile OTP, refresh rotation with reuse detection, lockout, password reset
- Customer and partner self-registration; partner KYB onboarding (documents with virus/type check, encrypted financials, Q&A, approval gate)
- Admin partner console: approve / reject / suspend / tier / documents / financials; engineer verification
- Customer sites (map pin), contacts, devices; 5-step service request with rate-card snapshot, priority rules and photos
- Admin-first triage, PostGIS partner search (10/25/50 km) with eligibility reasons, manual allocation, capacity control
- Partner engineer assignment (API; UI page has a bug), change engineer, return; admin reallocation
- Engineer field flow: GPS check-in ≤300 m, before/after photos, hold/resume, quotes, completion OTP, admin override
- Rating, 72 h auto-close, SLA clocks (24×7 / business hours, holidays, pause on hold), complaints with 48 h / 7 day targets
- Offline engineer mode with idempotent sync
- Realtime updates (socket.io), email notifications (Mailpit), hash-chained append-only audit log
- **Phase 5:** Control Centre, dashboard summary, ops map, coverage gaps, partner scorecards, background Excel/CSV exports, Operations settings (SLA / rules / holidays / tiers / templates)

### ⚠️ Present but not active, or partial
| Item | Reality |
|---|---|
| **Partner request pages** | Blocked by the missing `scope="PARTNER"` (bug) |
| **Phase 5** | Code done, tests green, **not committed** and **migration not applied** to the dev DB |
| SMS | Console provider: SMS deliveries are recorded as SKIPPED. MSG91 needs the DLT sender, template and keys. |
| KYB | Sandbox only (format checks). There is no live GST/PAN/MCA provider. |
| PostgreSQL RLS | Policies exist and are tested, but the running app connects as the admin DB user and never switches RLS on (`withPartnerRls` is not called; `DATABASE_RW_URL` is unused). Isolation comes from query filters. |
| CSRF | A token cookie is set but no server check of the header exists; refresh/logout use an Origin allowlist. Low risk because the API uses bearer tokens. |
| Python data service | Scaffold only; the API never calls it |
| Dispatch waves / weights / tier_limits settings | Seeded but not used; allocation is manual |
| Settings keys | `ticket_rules`: only `closureWindowHours` is read. GPS 300 m and OTP 24 h are hard-coded. |
| REOPENED status | In the enum and the UI labels, but no flow reopens a ticket |
| `ticket:accept_offer` | Permission exists, no route |

### ❌ Not built
- Admin "create user / change role" (admins come from the seed only)
- Partner "edit services" screen (the API exists)
- Dark mode in the portal; native mobile app (the engineer uses the web app on a phone)
- Payments / invoicing, live MSG91, live KYB, AI features

> **Tanglish:** Manager-kitta honest-aa sollunga: Phase 1–5 core flow ellam build aagi e2e tests pass aagudhu. Aana SMS ippo console mode (DLT approval-kaga wait), KYB sandbox, Python service scaffold, RLS policies irukku aana runtime-la on aagala, partner request page-la oru bug irukku. Ivai "next steps"-aa present pannunga.

---

## 12. Manager Q&A cheat sheet

| Likely question | Short answer |
|---|---|
| **How does a ticket reach the right partner?** | Every ticket goes to the AnexSECURE admin first (no blind broadcast). The admin sees partners ranked by PostGIS distance (10/25/50 km rings), with product skill, capacity, verified engineers and rating, then allocates manually. Ineligible partners show the reason. |
| **Does the customer know which vendor came?** | No. Strict white-label: the customer sees only AnexSECURE, the engineer's first name and AXE ID. The API never returns partner fields to customers; an e2e test checks it. |
| **How do we know the engineer actually went to the site?** | GPS check-in must be within 300 m of the site pin with accuracy ≤200 m; a before photo is needed to start, an after photo to finish, and the customer's 6-digit OTP to complete. Photos are virus- and file-type-checked. |
| **What if the customer isn't there for the OTP?** | The customer can enter the code in the portal later. Otherwise an Ops Manager or Super Admin uses "Complete without OTP" with a mandatory reason, which is audited. |
| **How is SLA measured?** | Per priority: assign / reach / complete deadlines. CRITICAL and HIGH run 24×7; NORMAL and LOW run business hours minus holidays. The clock pauses on hold. A background sweeper (every 60 s) stamps breaches, reminders and escalations. All editable in Settings → Operations, no code change. |
| **How is partner performance judged?** | Daily scorecard over 90 days: on-time 30, rating 25, first-visit fix 15, complaints 15, moves 15 = 0–100, banded TOP / GOOD / WATCH / ACTION / NEW. Weights are configurable. |
| **Can one partner see another's data?** | No. Every partner API filters by the partner id inside the signed JWT. RLS policies are also in the DB (tested), and turning them on at runtime is a planned hardening step. |
| **Is it secure?** | Admin 2FA mandatory; ES256 JWTs (10–15 minutes) in memory only; httpOnly refresh cookie with rotation and theft detection; argon2 passwords; lockout; OTPs stored as HMAC; bank data AES-256-GCM; deny-by-default permissions; rate limiting; tamper-evident audit chain; CI with secret scan and Trivy. |
| **What if the network drops in the field?** | The engineer app queues actions in IndexedDB and syncs in order when the signal returns; idempotency keys stop duplicates; conflicting actions are rejected one by one with a clear message. |
| **What if two admins click Allocate together?** | Optimistic locking (`version`): one succeeds, the other gets `CONCURRENT_UPDATE`. Capacity counters are incremented atomically, so a partner can't be overbooked (race tests in e2e). |
| **Are notifications reliable?** | Transactional outbox: the event is saved with the change, then a worker delivers it with retries and one-time de-duplication per user and channel. Email works now; SMS waits for DLT. |
| **Can it scale?** | The API is stateless (JWT); realtime fans out through Valkey pub/sub so multiple API instances work; workers use `FOR UPDATE SKIP LOCKED`; there are DB indexes on status, priority, partner and pincode; reports run in the background. |
| **Where is the AI / Python part?** | The FastAPI data-service is scaffolded and secured (internal JWT) for future OCR of documents, pincode ETL, AI issue triage and photo-fraud signals. All modules are disabled and the API doesn't call it yet. |
| **How is quality ensured?** | 91 API e2e tests across 11 spec files (one per phase) on an isolated test DB, plus unit tests; CI runs lint, typecheck, tests, build, e2e, a dependency audit and security scans on every push. |
| **What's left?** | Fix the partner requests page scope, commit Phase 5 and migrate, MSG91 after DLT, live KYB, runtime RLS, reopen flow, admin user management, payments. |

> **Tanglish:** Manager kekka chance irukura kelvigal: "partner-a eppadi select pannrom?" (admin manual, PostGIS distance + skill + capacity), "customer-ku vendor theriyuma?" (theriyaadhu, white-label), "engineer site-ku ponaara nu eppadi theriyum?" (GPS 300 m + photos + customer OTP), "SLA eppadi?" (priority-wise, sweeper ovvoru nimisham check pannum), "secure-aa?" (2FA, JWT, encryption, audit chain), "network illana?" (offline sync). Indha table-a memorize pannunga, podhum.

---

*Generated from code analysis on 2026-12-22. Key sources: `apps/api/src/modules/**`, `apps/api/prisma/schema.prisma` and `seed.ts`, `packages/shared/src/permissions.ts`, `apps/admin-web/src/app/**`, `apps/portal-web/src/app/**`, `packages/api-client/src/http-client.ts`, `docs/ANEXTICKET_V4_FLOW_SPEC.md`, `README.md`.*
