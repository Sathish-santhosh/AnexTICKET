# AnexTicket v4.0 — AnexGATE / AnexSECURE Multi-Product & Admin-First Flow Specification

**Status:** Authoritative Override (supersedes v3.1 CCTV-only & auto-wave direct dispatch rules in `CCTV_Platform_Project_Pack/` where they conflict)
**Owner:** AnexGATE / AnexSECURE
**Effective Date:** 19 December 2026

---

## 1. Product Ecosystem Scope (All-India Multi-Product)

AnexTicket is **not** limited to CCTV. It covers the full **AnexGATE / AnexSECURE** hardware & security product portfolio across India (extensible dynamically via Admin Settings):

| Code | Product Line | Representative Assets & Issues |
|---|---|---|
| `CCTV` | CCTV & Surveillance | IP/HD/PTZ cameras, DVR/NVR recorders, PoE switches, SMPS/UPS, cabling |
| `IAS` | Intrusion Alarm System | Burglar alarm panels, PIR/motion sensors, door & window contacts, glass-break detectors, sirens, keypads |
| `ACS` | Access Control & Time Attendance | Biometric/face and card readers, door controllers, EM locks, boom barriers, turnstiles, attendance terminals |
| `AFAS` | Fire Alarm System | Fire alarm panels, smoke & heat detectors, manual call points, hooters, response indicators, loop wiring |

`ROUTER`, `FIREWALL` and `OT_SHIELD` are retired (migration `20261228000002_security_product_lines`): their rows stay inactive so old tickets keep their history, but they cannot be picked any more.

---

## 2. Core Business Flow (Admin-First Triage & Partner Allocation)

```mermaid
flowchart LR
  C["End Customer\n(AnexTicket Portal / App)"] -->|"1. Raises Ticket\n(Product + Site + Issue)"| A["AnexSECURE Admin\n(Command Console)"]
  A -->|"2. Reviews Priority & Searches\nNearby Verified Partners\n(PostGIS + Product Skill + Capacity)"| P["Authorized Service Partner\n(Internal Desk)"]
  A -->|"3. Allocates Ticket\nto Selected Partner"| P
  P -->|"4. Assigns Verified\nSkilled Engineer"| E["Field Engineer\n(AnexSECURE Certified ID)"]
  E -->|"5. On the Way -> Reached (GPS)\n-> Before/After Photos -> Quote"| C
  C -->|"6. Completion OTP\n& Rating (1-5)"| A
```

### Mandatory Operational & White-Label Rules
1. **Admin-First Intake (NO blind auto-broadcast to partners):** Every customer ticket lands **first** at the **AnexSECURE Admin Command Console** (`CREATED → ADMIN_TRIAGE`).
2. **Nearby Partner Search & Allocation:** AnexSECURE Operations searches verified all-India Partners matching:
   - Active & approved status (`documents_valid = true`)
   - Supported product line (`CCTV` / `IAS` / `ACS` / `AFAS`)
   - PostGIS coverage (pincode match or `10 / 25 / 50 km` search rings)
   - Capacity (`open_ticket_count < max_open_tickets`) & ≥ 1 verified skilled Engineer
   - Not blocked for that customer
   Admin explicitly **allocates** the ticket to the chosen Partner (`ADMIN_TRIAGE → ALLOCATED`).
3. **Engineer Execution:** The allocated Partner assigns a verified Engineer (`ALLOCATED → ENGINEER_ASSIGNED`). The Engineer executes the visit (`ON_THE_WAY → REACHED → IN_PROGRESS → PENDING_CONFIRMATION → COMPLETED → CLOSED`), pausing on `ON_HOLD` when awaiting parts/revisit.
4. **STRICT CUSTOMER WHITE-LABEL RULE:**
   - **End customers must NEVER know that intermediate Partner/Vendor companies exist.**
   - All customer-facing portals, landing pages, SMS/emails, push notifications, and API DTOs display **only `AnexGATE` / `AnexSECURE`** branding and the assigned Engineer's **photo, first name, and AnexSECURE Engineer ID**.
   - Partner portal login is separated behind an unobtrusive `Authorized Service Desk` link (`/login?tab=PARTNER`), never promoted in customer journeys.
   - Contract tests (Phase 3/4) must assert customer API responses never include `partnerId`, `partnerName`, `legalName`, `gstin`, or `partnerPhone`.

---

## 3. Updated Ticket State Machine (v4.0)

| Status | Internal Meaning (Admin / Partner) | Customer Sees (White-Labeled) |
|---|---|---|
| `CREATED` | Ticket submitted by customer | Request received by AnexSECURE |
| `ADMIN_TRIAGE` | **In AnexSECURE Admin queue awaiting review & partner allocation** | AnexSECURE team reviewing your request |
| `ALLOCATED` | Admin allocated ticket to a verified Partner | Service team assigned by AnexSECURE |
| `ENGINEER_ASSIGNED` | Partner assigned a verified Engineer | AnexSECURE certified engineer assigned |
| `ON_THE_WAY` | Engineer travelling to site | Engineer on the way |
| `REACHED` | Engineer arrived (GPS ≤ 300 m check) | Engineer arrived at site |
| `IN_PROGRESS` | Active work (≥ 1 before photo) | Service work in progress |
| `ON_HOLD` | Paused (parts / revisit / customer absent) | Scheduled follow-up visit planned |
| `PENDING_CONFIRMATION` | After photos + notes uploaded; completion OTP sent | Please confirm service completion |
| `COMPLETED` | Customer OTP / override confirmed | Completed — please rate your experience |
| `CLOSED` | Rated or 72h closure period elapsed | Closed |
| `REOPENED` | Reopened within 7 days (lands at AnexSECURE Admin first) | Reopened with AnexSECURE support |
| `CANCELLED` | Terminal cancellation (reason audited) | Cancelled |

---

## 4. Updated RBAC Delta
- Added `ticket:allocate_partner` permission — granted strictly to `SUPER_ADMIN` and `OPERATIONS_MANAGER`.
- Customer ticket creation routes strictly to `ADMIN_TRIAGE`; partners never receive unallocated customer contact/address records.
