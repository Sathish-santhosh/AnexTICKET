# AnexTicket (AnexGATE / AnexSECURE) — Management & Business HLD

> **v4.0 Amendment (19 Dec 2026 — Authoritative Override):** See [`../docs/ANEXTICKET_V4_FLOW_SPEC.md`](../docs/ANEXTICKET_V4_FLOW_SPEC.md).
> 1. Scope expanded from CCTV-only to all **AnexGATE / AnexSECURE** product lines across India: **CCTV, Routers, Firewalls, and OT Shield**.
> 2. **Admin-First Allocation replaces direct customer-to-partner auto-wave broadcast:** Customer ticket → **AnexSECURE Admin Triage (`ADMIN_TRIAGE`)** → Admin searches nearby verified Partners & **allocates** (`ALLOCATED`) → Partner assigns verified Engineer (`ENGINEER_ASSIGNED`) → Service & OTP closure.
> 3. **Strict White-Label Rule:** End customers must never see or learn that intermediate Partner/Vendor companies exist; everything appears as **AnexGATE / AnexSECURE** directly.

# CCTV Service Partner Network Platform
## Business High-Level Design (HLD) — Management Review · Version 3.1

| | |
|---|---|
| **Document** | 01 of 5 — Business HLD for management |
| **Version / date** | 3.1 · 17 December 2026 (review round 2 — see document 05 §6) |
| **Audience** | Management, business owners, operations and project stakeholders |
| **Status** | Draft for management approval |
| **Replaces** | `CCTV_Platform_Management_HLD` (v1, v2) and `CCTV_Manager_Explanation_Business_Flow.html` |
| **Companion documents** | 02 Technical System Design · 03 AWS Deployment Architecture · 04 Project Plan, Risks & Decisions · 05 Document Review Report |

---

## 0. At a Glance

**What we are building:** one platform that connects customers who need CCTV installation, repair or maintenance with **verified service partners** across India. The company controls quality, partners do the work, and the customer deals with one trusted platform brand.

**How it works in one line:**
Admin approves Partner → Customer raises a request → Platform offers it to nearby approved Partners → first Partner to accept assigns an Engineer → Engineer completes the job with photo proof → Customer confirms with an OTP → request is closed and measured.

```mermaid
flowchart LR
  S1["1 - NETWORK<br/>Admin verifies and<br/>approves Partners"] --> S2["2 - REQUEST<br/>Customer adds site and<br/>raises a request"]
  S2 --> S3["3 - ALLOCATION<br/>Platform offers request<br/>to nearby Partners"]
  S3 --> S4["4 - SERVICE<br/>Partner assigns Engineer,<br/>Engineer does the work"]
  S4 --> S5["5 - CLOSURE<br/>Customer confirms,<br/>rates and request closes"]
```

| Item | Summary |
|---|---|
| Users | Admin (our company), Partner (CCTV service company), Engineer (partner's field staff), Customer (individual or business) |
| Applications | 5 — Admin Web, Partner Web, Customer Web, Customer Mobile App, Partner & Engineer Mobile App |
| Core promise | Every request is routed, tracked, proven and closed — nothing is left unattended |
| Hosting | Amazon Web Services (AWS), Mumbai region, India data residency |
| Indicative timeline | MVP pilot in about **14 weeks**; full version 1 in about **24 weeks** (recommended team of about 10 full-time people) |
| Indicative hosting cost | About **₹1.1 – 1.3 lakh per month** at launch for production plus test environments — **AWS hosting only** (details in document 03 §13). The total project budget, including the team, is in document 04 §13 |
| What management must do | Approve the **18 business decisions** in Section 13 — each has a recommended default — and the **8 proposed changes** from review round 2 (Section 13.1) |

---

## 1. Project Overview

### 1.1 The problem today

- Service requests come in by phone, WhatsApp and email and are coordinated manually.
- Requests get missed, delayed or forgotten because nobody owns the follow-up.
- There is no proof of work (photos, time on site, customer confirmation).
- Management cannot see which partners perform well, which areas have no coverage, or where demand is growing.
- Customer and partner information is shared informally, with privacy risk.

### 1.2 The solution

A central platform, operated by our company as **Admin**, where:

1. Partners register, are verified (company, documents, financials) and approved by Admin.
2. Approved Partners define the **areas** and **services** they cover.
3. Customers register their sites and CCTV devices and raise service requests.
4. The platform offers each request **only** to approved Partners covering that location.
5. One Partner accepts, assigns an Engineer, and the Engineer completes the job with evidence.
6. The Customer verifies completion and gives feedback.
7. Every step is time-stamped, so Admin sees delays, performance and coverage gaps in real time.

### 1.3 Business objectives and how we will measure them

| # | Objective | How we measure it (KPI) | Proposed target for year 1 |
|---|---|---|---|
| 1 | Build a verified partner network across India | Approved active partners; pincodes covered | Pilot city: ≥ 15 active partners covering ≥ 90% of the city's pincodes; national targets per region set by management before launch |
| 2 | Route requests to the right partner quickly | Median time from request to partner acceptance | Under 30 minutes in covered areas |
| 3 | Track every request from creation to closure | Requests with complete timeline and evidence | 100% |
| 4 | Stop requests being missed | Requests unassigned for more than 1 hour **within operating hours** without Admin action (Critical: any hour) | 0 |
| 5 | Give management visibility | Live dashboards for network, operations, performance and coverage | Available from MVP |
| 6 | Protect customer and partner data | Reportable personal-data breaches; incidents reported on time; audit coverage of sensitive actions | 0 reportable breaches; 100% of incidents reported within the legal time limits; 100% audited |
| 7 | Deliver good service | Average rating (rated jobs only); first-visit fix rate; SLA compliance per stage | Rating ≥ 4.2/5; first-visit fix ≥ 75%; "engineer on site" within SLA ≥ 90% and "work completed" within SLA ≥ 85%, for every priority |

Targets are proposals for management to confirm. Auto-closed requests without a rating are excluded from the rating KPI and reported separately.

### 1.4 What is in and out of scope

| In scope for version 1 | Planned for phase 2 (after launch) | Out of scope |
|---|---|---|
| Partner registration, document and financial review, approval | Online payments, partner commission and payouts, GST invoices (see proposal P-5 for a v1 minimum) | Selling CCTV hardware online |
| Published rate card, visit charge and quote approval for extra parts (Section 5.10) | Parts catalogue with stock | |
| Coverage by pincode and radius | Coverage drawn as a map polygon | Live video streaming from customer cameras |
| Customer sites, devices and service requests | Annual Maintenance Contracts (AMC) and scheduled preventive visits | Partner accounting or payroll |
| Dispatch to nearby partners, acceptance, engineer assignment | Masked calling between engineer and customer | |
| Engineer visit updates, photo evidence, OTP completion | Business customers with many users and approval flows | |
| Reminders, escalation, reassignment | Outbound integrations (webhooks) for enterprise customers | |
| Dashboards, reports, coverage-gap analysis | AI-assisted issue triage and partner ranking | |
| English at MVP; Tamil and Hindi in mobile apps by v1 | More Indian languages | |

---

## 2. People Who Use the Platform

```mermaid
flowchart TB
  subgraph COMPANY["Our company - Admin team"]
    SA["Super Admin"]
    OPS["Operations Manager"]
    VER["Verification Officer"]
    SUP["Support Agent"]
    MGT["Management Viewer"]
  end
  subgraph PARTNERORG["Partner company"]
    PO["Partner Owner"]
    PM["Partner Manager / Dispatcher"]
    ENG["Engineer"]
  end
  CUST["Customer - individual or business"]
  COMPANY -- "approves, monitors, escalates" --> PARTNERORG
  CUST -- "raises service request" --> PLAT(("Platform"))
  PLAT -- "offers request" --> PARTNERORG
  PO --> PM --> ENG
  ENG -- "visits site, completes work" --> CUST
```

### 2.1 Admin — our company

The Admin team operates and controls the platform. **New in v3:** Admin is split into team roles so that each person has only the access they need.

| Admin team role | Main responsibilities | Cannot do |
|---|---|---|
| Super Admin | Platform settings, admin users, policies, final approvals | — |
| Operations Manager | Monitor requests, handle unassigned/delayed/escalated requests, reassign, suspend partners | Change platform-wide security settings |
| Verification Officer | Review partner applications, documents and financials; assign tiers | Reassign requests |
| Support Agent | Answer customer and partner queries, view request timelines, log complaints | See partner financial documents |
| Management Viewer | Read-only dashboards and reports | Change any record |

Admin responsibilities overall:

- Review and approve Partner applications; verify company, business and financial documents.
- Assign financial tiers under the approved company policy.
- Monitor Customers, Partners and all service requests.
- Identify areas with insufficient Partner coverage.
- Handle unassigned, delayed, disputed and escalated requests.
- Review operational reports and Partner performance.
- Configure service categories, issue types, response timelines, dispatch rules and notification templates.

### 2.2 Partner — CCTV service company

A Partner is a registered CCTV service company. **New in v3:** a Partner can have more than one office user.

| Partner role | Main responsibilities |
|---|---|
| Partner Owner | Registration, documents, financial details, coverage, users, engineers, all requests |
| Partner Manager / Dispatcher | Accept or reject requests, assign engineers, monitor progress |
| Engineer | Field work only (see 2.4) |

- Register the company and submit required documents.
- Complete business and financial verification.
- Define supported locations and service categories.
- Receive relevant service requests and accept or reject them within the response window.
- Assign Engineers to accepted requests and monitor progress.
- Review completion reports and maintain Engineer records.

### 2.3 Customer — service request owner

A Customer may be an individual (home, shop) or a business (office, factory, school, multiple sites).

- Register with mobile number (OTP) and maintain contact details.
- Add service sites (addresses with map pin) and CCTV devices (camera, DVR, NVR and others).
- Raise a service request, describe the issue, attach photos or videos.
- Track progress in real time, verify completion with an OTP and give feedback.
- Raise a complaint or reopen a request if the problem returns.

### 2.4 Engineer — Partner's field staff

- View jobs assigned by their Partner.
- Review issue, device and site details; navigate to the site.
- Update **On the Way**, **Reached**, **In Progress**, **On Hold** and completion.
- Upload before-and-after photos, record parts used and work notes.
- Complete the customer OTP verification.

**Role distinction:** an Engineer is **not** an independent Partner. An Engineer belongs to exactly one Partner company at a time and can see only jobs assigned to them.

**New in v3 — Engineer verification:** before an Engineer can receive jobs, the Partner uploads the Engineer's photo and government ID proof (Aadhaar stored masked, last 4 digits only). Admin can spot-check. Customers see the Engineer's photo, first name and Engineer ID, so they know who is coming to their premises. **Proposed P-7:** police verification certificate (or a background check through the KYB provider) for every Engineer, within 60 days of joining.

**Engineer conduct on site (v3.1):** Engineers never ask for or record the customer's DVR/NVR admin password in notes or photos. If access is needed, the customer enters it or creates a temporary user that is removed after the visit. Engineers do not view, copy or export recorded footage beyond what the fault needs, and never take footage off site. This is written into the Partner agreement and the Engineer app shows the rule before work starts.

---

## 3. Applications and User Experience

| User | Web application | Mobile application |
|---|---|---|
| Admin | Full Admin Portal (separate secure website) | Not required in version 1 |
| Partner | Full Partner Portal | Partner & Engineer App (partner screens) |
| Engineer | Not required | Partner & Engineer App (main working tool) |
| Customer | Customer Portal | Customer App |

```mermaid
flowchart LR
  subgraph WEB["Web - works in any browser"]
    AW["Admin Portal"]
    PW["Partner Portal"]
    CW["Customer Portal"]
  end
  subgraph MOBILE["Mobile - Android and iPhone"]
    CA["Customer App"]
    PA["Partner & Engineer App"]
  end
  WEB --> CORE(("One secure platform<br/>one set of rules"))
  MOBILE --> CORE
```

**Design principles:**

- **One platform, one set of rules.** Web and mobile apps use the same backend, so a request behaves the same everywhere.
- **Each user sees only what they need.** Screens and actions are role-based.
- **Mobile-first for the field.** The Engineer app works with poor network: updates are saved on the phone and sent when signal returns.
- **Simple language.** Customer and Engineer apps will support English, Tamil and Hindi by version 1.
- **Platform brand only for customers.** Customers never see the Partner company's name or phone number (subject to proposal P-1, Section 13.1, which a legal check may require).
- **Accessible.** Websites and apps follow WCAG 2.2 level AA (and GIGW where government customers need it).
- **Help is one tap away.** Every screen has a help link: helpline (Mon – Sat 8 am – 8 pm, Tamil, Hindi and English; Critical requests 24 × 7), in-app support ticket and email.

### 3.1 Main screens by user

| Customer | Partner | Engineer | Admin |
|---|---|---|---|
| Sign up / login (OTP) | Registration (4 steps) and application status | Login | Login with 2-step verification |
| Home: my open requests | Dashboard: KPIs, charts, coverage map | Today's jobs | Overview dashboard with India map |
| My sites and devices | Coverage areas and services | Job details and navigation | Partner applications and verification queue |
| Raise a service request | Incoming requests (accept / reject) | Status updates | Partner directory and partner detail |
| My requests and live timeline | My requests and engineer assignment | Photos, parts, notes | Customer directory |
| Engineer details (photo, ID) | Engineers: add, verify, availability | Customer OTP check | Request control centre (all requests) |
| Confirm completion, rate | Reports and exports | Job history | Coverage and pincode intelligence |
| Complaints / reopen | Company profile, documents, financials | Profile | Financial review and tiers |
| Notifications, profile, help | Users, notifications | | Settings, templates, audit log, reports |

---

## 4. Complete Business Journey

```mermaid
flowchart TD
  A["Admin sets up service categories, rules and timelines"] --> B["Partner registers"]
  B --> C["Admin reviews company, documents and financial details"]
  C --> D{"Partner approved?"}
  D -- "Needs more info" --> E["Admin requests more information"]
  E --> B
  D -- "No" --> E2["Rejected with reason"]
  D -- "Yes" --> F["Partner sets coverage, services and engineers"]
  F --> G["Customer registers, adds sites and CCTV devices"]
  G --> H["Customer raises a service request"]
  H --> I["Platform finds approved Partners covering the location"]
  I --> J{"A Partner accepts in time?"}
  J -- "No" --> K["Offer to next group, then Admin assigns manually"]
  K --> J
  J -- "Yes" --> L["Partner assigns a verified Engineer"]
  L --> M["Engineer visits, works and uploads proof"]
  M --> N["Customer confirms with OTP"]
  N --> O["Customer rates the service"]
  O --> P["Request closed and counted in reports"]
```

**Simple explanation:** first, the company builds and verifies the Partner network. Customers then raise service requests. The platform routes each request to a suitable nearby Partner. The Partner sends a verified Engineer, the work is completed with photo proof, and the Customer confirms the service.

---

## 5. Detailed Business Workflows

### 5.1 Partner registration and approval

1. Partner opens the registration page (web or app).
2. **Step 1 — Company:** company name, type, owner, contact, office address, GST, PAN.
3. **Step 2 — Documents:** registration certificate, GST certificate, PAN, owner ID, address proof, bank proof.
4. **Step 3 — Financials:** turnover, net worth, tax returns and supporting documents (see 5.2), with consent for verification checks.
5. **Step 4 — Services and areas:** service categories offered and requested coverage.
6. Application is submitted and the Partner can log in to see its **application status** and respond to Admin questions. Operational features stay locked until approval.
7. The platform runs automatic checks where available (GST, PAN, company and bank-account verification).
8. A failed or unavailable automatic check **does not** reject the Partner; it flags the application for manual review.
9. Admin approves, rejects with a reason, or requests more information.
10. After approval, the Partner adds Engineers and activates coverage. Only approved, active Partners with at least one verified Engineer can receive requests.

```mermaid
flowchart TD
  A["Partner starts registration"] --> B["Company and owner details"]
  B --> C["Upload business documents"]
  C --> D["Submit financial details with consent"]
  D --> D2["Select services and requested areas"]
  D2 --> E["Application submitted - Pending Review"]
  E --> V["Automatic checks: GST, PAN, company, bank"]
  V --> F{"Checks passed?"}
  F -- "Failed or unavailable" --> G["Flag for manual review"]
  F -- "Passed" --> H["Verification Officer reviews"]
  G --> H
  H --> I{"Decision"}
  I -- "More details needed" --> J["Partner updates application"]
  J --> E
  I -- "Reject" --> K["Rejected with reason - Partner notified"]
  I -- "Approve" --> L["Approved and tier assigned"]
  L --> M["Partner adds and verifies Engineers"]
  M --> N["Partner activates coverage"]
  N --> O["Eligible to receive requests"]
```

**Management controls:**

- Approval must be performed by an authorised Admin user; every decision is recorded with name, time and reason.
- Rejected, suspended or inactive Partners never receive new requests.
- Admin can **suspend** a Partner at any time (for example after repeated complaints). Active requests of a suspended Partner are moved to Admin for reassignment.
- Documents with expiry dates (for example certificates) trigger a renewal reminder 30 days before expiry.

### 5.2 Partner financial review

Financial information helps the company assess a Partner's business strength and decide how much work to give them.

| Information | How it is collected | How it is checked |
|---|---|---|
| Annual turnover | Form field | Compared with GST returns |
| Declared net worth | Form field and CA certificate | Admin review |
| Balance sheet and profit-and-loss (last 2 years) | PDF upload | Admin review; figures can be auto-read from the PDF |
| Income-tax returns (last 2 years) | PDF upload | Admin review |
| GST and PAN | Form field | Online verification service |
| Company registration or Udyam (MSME) | Form field and document | Online verification service |
| Bank account | Account details | Bank account verification (small test credit) |
| Commercial credit score (optional) | Only with Partner's written consent | Credit bureau report |

```mermaid
flowchart TD
  A["Partner submits financial information"] --> B["Platform records consent"]
  B --> C["Automatic checks where available"]
  C --> D["Verification Officer opens financial review"]
  D --> E["Review turnover, net worth and documents"]
  E --> F{"Information sufficient?"}
  F -- "No" --> G["Request clarification or more documents"]
  G --> A
  F -- "Yes" --> H["Assign tier A, B or C under approved policy"]
  H --> I["Tier sets workload and coverage limits"]
  I --> J["Annual re-verification reminder scheduled"]
```

**Proposed tier meaning (for approval):**

| Tier | Meaning | What it controls in version 1 |
|---|---|---|
| A | Strong financials, clean checks | Up to 30 open requests at once; coverage radius up to 50 km |
| B | Moderate | Up to 15 open requests; radius up to 25 km |
| C | New or limited data | Up to 5 open requests; radius up to 10 km; reviewed again after 3 months |

Numbers are examples for discussion; Admin can change them in settings without software changes.

**Privacy:** financial documents and verification results are visible **only** to authorised Admin users (Verification Officer, Super Admin) and the Partner's own Owner account. Customers, Engineers and Support Agents never see them. Every view of a financial document is recorded.

### 5.3 Customer registration and device setup

1. Customer signs up with mobile number and OTP (email optional).
2. Customer adds one or more **sites** (home, shop, office) with address, map pin and site contact person.
3. Customer registers CCTV devices at each site: cameras, DVR, NVR, cables, power supply, with brand, model, serial number and warranty date where known.
4. Customer can raise a request even if the device is not registered yet (quick request); the device can be added later by the Engineer.

```mermaid
flowchart TD
  A["Customer signs up with mobile OTP"] --> B["Add contact details"]
  B --> C["Add site address and confirm map pin"]
  C --> C2["Add site contact person if different"]
  C2 --> D["Register CCTV devices at the site"]
  D --> F{"Add another device or site?"}
  F -- "Yes" --> C
  F -- "No" --> G["Profile ready - can raise requests"]
```

### 5.4 Service request and partner matching (central flow)

1. Customer selects the site and device (or chooses "quick request").
2. Customer selects the **service type** (repair, installation, maintenance), the **issue** (for example "no video", "DVR not recording", "camera offline") and describes the problem.
3. Customer chooses a preferred visit time and can attach photos or videos. The customer picks a priority from plain questions ("Are all cameras down?", "Is recording stopped?"); the platform suggests the priority, and Support can re-classify it with a reason. Customers who repeatedly mark requests Critical without cause are flagged.
4. The platform checks the location and finds Partners that are **approved, active, cover that location, offer that service, and have capacity**.
5. The request is offered in **groups (waves)** — nearest and best-performing Partners first.
6. Each Partner can accept or reject within the response window.
7. The **first valid acceptance** wins; all other offers are closed automatically.
8. If nobody accepts after the last wave, the request becomes **Unassigned** and Admin is alerted immediately for manual assignment.

```mermaid
flowchart TD
  A["Customer selects site and device"] --> B["Select service type and issue"]
  B --> C["Preferred time, photos, submit"]
  C --> D["Platform checks location and service"]
  D --> E["Find approved Partners covering the location"]
  E --> F["Filter: service offered, capacity, not suspended"]
  F --> G{"Eligible Partners found?"}
  G -- "No" --> H["Unassigned"]
  H --> I["Admin alerted for manual assignment"]
  G -- "Yes" --> J["Wave 1: nearest top Partners"]
  J --> K{"Accepted within window?"}
  K -- "Yes" --> L["First valid acceptance confirmed"]
  L --> M["Other offers closed"]
  M --> N["Partner receives full request details"]
  K -- "No" --> O["Next wave: wider distance"]
  O --> P{"More waves?"}
  P -- "Yes" --> K
  P -- "No" --> H
```

**How to explain matching:** the platform does **not** send every request to every vendor in India. It checks the Customer's location and sends the request only to approved Partners whose coverage includes that location, nearest and best-rated first.

**Proposed dispatch policy (configurable by Admin, for approval):**

| Wave | Distance from site | Partners offered | Response window |
|---|---|---|---|
| 1 | 0 – 10 km | Up to 5 best-ranked | 10 minutes |
| 2 | 10 – 25 km | Up to 5 best-ranked | 15 minutes |
| 3 | 25 – 50 km | Up to 5 best-ranked | 20 minutes |
| After wave 3 | — | Admin manual assignment | Admin alerted immediately |

Ranking considers distance, rating, acceptance rate, current workload and tier — not distance alone. Ranking decides **who is offered** a request in each wave; within a wave, the first valid acceptance wins.

**Pincode and radius coverage together:** a Partner that lists the customer's pincode is offered the request from wave 1, whatever the distance of its office. Distance rings apply to Partners that cover by radius.

**What a Partner sees before accepting:** area (locality and pincode), approximate distance, service type, issue, device type and preferred time. **Customer name, phone and exact address are shown only after acceptance.**

### 5.5 Partner accepts and assigns an Engineer

1. Partner reviews the accepted request with full customer and site details.
2. Partner checks Engineer availability, skills and current workload.
3. Partner assigns a verified Engineer and confirms the visit time.
4. Engineer receives the job on the mobile app; Customer receives the Engineer's photo, first name, Engineer ID and planned visit time.
5. If the Partner cannot serve after accepting, it can **release** the request once, with a reason, before the Engineer starts travelling (also after an Engineer is assigned, as long as travel has not started). The request is offered again to other Partners; releases count against the Partner's performance score.

```mermaid
flowchart TD
  A["Partner accepted request"] --> B["Review issue, site and visit time"]
  B --> C["Check Engineer availability and skills"]
  C --> D{"Suitable Engineer available?"}
  D -- "No" --> E{"Can arrange soon?"}
  E -- "Yes" --> C
  E -- "No" --> R["Release request with reason - re-offered"]
  D -- "Yes" --> F["Assign Engineer and confirm visit time"]
  F --> G["Engineer receives job"]
  G --> H["Customer receives Engineer photo, name, ID and time"]
  H --> I["Partner monitors progress"]
```

### 5.6 Engineer visit and service completion

1. Engineer updates **On the Way**; the Customer can see that the Engineer is travelling.
2. Engineer reaches the site and updates **Reached**. The app checks that the Engineer is near the site location.
3. Where configured, the Customer shares an **arrival OTP**.
4. Engineer updates **In Progress**, takes **before** photos and performs the work.
5. If parts must be ordered or a second visit is needed, the Engineer marks **On Hold** with a reason and a planned revisit date.
6. Engineer records work done, parts used, takes **after** photos and submits the completion report.
7. The Customer receives a **completion OTP** and shares it with the Engineer, or confirms in the app.
8. The request becomes **Completed**; the Customer is asked to rate the service.

```mermaid
flowchart TD
  A["Engineer receives job"] --> B["On the Way"]
  B --> C["Reached - location check"]
  C --> D["Arrival OTP if configured"]
  D --> E["In Progress - before photos"]
  E --> F{"Can finish today?"}
  F -- "No - parts or revisit" --> G["On Hold with reason and revisit date"]
  G --> B
  F -- "Yes" --> H["Work notes, parts used, after photos"]
  H --> I["Submit completion report"]
  I --> J["Customer confirms with completion OTP"]
  J --> K{"Confirmed?"}
  K -- "No - not fixed" --> L["On Hold - revisit planned, Partner and Admin notified"]
  L --> B
  K -- "Yes" --> M["Completed"]
  M --> N["Rating and feedback"]
  N --> O["Closed"]
```

**If the customer is not available to confirm:** the Customer receives reminders. If completion evidence is present and the Customer does not respond or raise a complaint within **72 hours**, the request is auto-completed (proposed rule for approval). It then closes after a further **72-hour closure period** unless the Customer rates it earlier. Admin can also complete it with a recorded reason.

**If the customer is not at the site when the Engineer arrives:** the Engineer waits 15 minutes, calls through the platform, then records "customer not available" with photo and location. The request goes **On Hold**, the Customer is asked to pick a new time, and a visit charge may apply under the cancellation rules (5.9).

### 5.7 Delays, no response and escalation

The platform watches two different kinds of time:

| Timer | Measured in | Example | What happens |
|---|---|---|---|
| **Dispatch timer** | Minutes | Partner has 10 minutes to accept an offer | Offer expires, next wave is offered, then Admin |
| **Service timer (SLA)** | Hours | Engineer must reach the site within 24 business hours | Reminder, then escalation to Admin |

**Proposed service timelines by priority (for approval):**

| Priority | Example | Engineer assigned | Engineer on site | Work completed |
|---|---|---|---|---|
| Critical | All cameras down at a business | 1 hour | 4 hours | 8 hours |
| High | Recording stopped | 2 hours | 8 hours | 24 hours |
| Normal | One camera not working | 4 business hours | 24 business hours | 48 business hours |
| Low | Adjustment, new point, advice | 8 business hours | 48 business hours | 72 business hours |

"Business hours" means 8 am – 8 pm, Monday – Saturday, excluding holidays in the site's state. So "24 business hours" is about two working days. Critical and High run on the 24 × 7 clock.

**No-action reminder policy (refined in v3.1 — timers now depend on priority):**

| Priority | Reminder to Partner (app, web, email) | Escalation to Admin (+ SMS / WhatsApp to Partner) | Clock |
|---|---|---|---|
| Critical | 1 hour without action | 2 hours | 24 × 7 |
| High | 4 hours | 8 hours | 24 × 7 |
| Normal | 24 hours | 48 hours | Business hours |
| Low | 48 hours | 72 hours | Business hours |

- "Action" means an assignment, status update, note or photo. Any meaningful action stops the pending reminders.
- **On Hold pauses** the SLA and the no-action timer (for example while waiting for parts); they restart at the next visit.
- Critical requests need the Admin operations desk to be reachable 24 × 7 (on-call phone outside business hours) — see risk table, Section 14.
- In v3.0 the 24 h / 48 h timers applied to every request; that was too slow for Critical and High requests (proposal P-6 confirms the new table).

```mermaid
flowchart TD
  A["Request active"] --> B["Platform tracks last action time and SLA due time"]
  B --> C{"Reminder threshold passed with no action?"}
  C -- "No" --> B
  C -- "Yes" --> D["Remind Partner - app, web, email"]
  D --> E{"Escalation threshold passed with no action?"}
  E -- "No" --> B
  E -- "Yes" --> F["Escalate to Admin - SMS or WhatsApp to Partner"]
  F --> G["Operations Manager reviews"]
  G --> H{"Can current Partner continue?"}
  H -- "Yes" --> I["Continue with closer monitoring"]
  H -- "No" --> J["Reassign to another Partner"]
```

### 5.8 Customer feedback, complaints and closure

1. Customer receives the completion update and reviews the work summary and photos.
2. Customer rates the service (1 – 5 stars) and adds optional comments.
3. The request is **Closed** and counted in Partner and Admin reports.
4. If the problem returns within **7 days** (proposed), the Customer can **reopen** the same request. It goes back to the same Partner first, with Admin visibility. If that Partner declines, does not respond within 4 hours or is suspended, the request is offered to other Partners.
5. Customer can raise a **complaint** at any time; complaints are visible to Support and Operations and can trigger a partner review.
6. Partners and Engineers can also rate the Customer (for example abusive behaviour, unsafe site); repeated low ratings are reviewed by Operations.

**Complaint and dispute process (new in v3.1):**

| Step | Who | Time limit |
|---|---|---|
| Complaint logged (app, web, helpline) and acknowledged with a reference number | Support Agent | Within 48 hours |
| Investigation: timeline, photos, Partner and Engineer statement | Support + Operations Manager | Within 5 working days |
| Resolution: revisit at no cost, partner warning, refund or goodwill (when payments exist), or rejected with reason | Operations Manager | Within 7 working days (legal maximum 1 month) |
| Escalation if the customer is not satisfied | Grievance Officer (named on the website) | Final reply within 1 month of the complaint |

While a complaint is open, the request is flagged **Disputed** and cannot auto-complete. Damage to customer property is handled under the Partner agreement (Partner liable; Partner must hold suitable insurance — see 5.11).

### 5.9 Cancellation and rescheduling (new in v3)

| Situation | Proposed rule |
|---|---|
| Customer cancels before an Engineer is on the way | Free cancellation; Partner notified |
| Customer cancels after Engineer is on the way, has reached, or while On Hold | Allowed with reason; the published visit charge applies (5.10) |
| Customer asks to reschedule | Allowed up to 2 times; Partner confirms new time |
| Partner cannot serve after accepting | One release with reason before travel; request re-offered; affects Partner score |
| Engineer has to abort the trip (breakdown, emergency) | Engineer records the reason; Partner assigns another Engineer; Customer told the new time |
| Engineer cannot access site (customer absent, site locked) | Engineer records "customer not available" with photo and location; request goes On Hold; Partner reschedules |
| Admin cancels (duplicate, fake, out of service area — including requests nobody could take) | Allowed with reason; recorded in audit log |
| Admin moves a request to another Partner | Allowed at any stage before work starts, and while On Hold, with reason; the first Partner is notified |

### 5.10 Pricing, quotes and payment at the site (new in v3.1)

v3.0 had no money flow at all in version 1. Without at least the basics, Partners would set their own prices, customers would pay cash with no record, and the platform could not handle disputes about charges. Minimum for version 1 (full online payments stay in phase 2):

| Item | Version 1 rule |
|---|---|
| Rate card | Admin publishes a **standard rate card** per city: visit / inspection charge, labour per service type (for example camera repair, DVR setup, new camera point). Customers see it before booking |
| Quote approval | If the work or parts cost more than the visit charge, the Engineer sends an **itemised quote in the app**; the Customer approves it (OTP or tap) **before** work starts. No approval → only the visit charge |
| Parts | Engineer chooses parts from a basic list (name, brand, price) or enters them with a price; parts appear on the job summary |
| Who bills the customer | The **Partner** issues the invoice under its own GSTIN (the platform generates the invoice PDF from the job summary). The platform's own fee to the Partner is billed separately (see P-5) |
| How the customer pays | Cash or the Partner's UPI at the site in v1, recorded in the app (amount, mode, reference). Online payment through the platform in phase 2 |
| Installation jobs | A **site survey** visit comes first; the Partner submits a quotation (cameras, cables, labour) for customer approval. In v1 the Partner supplies the hardware; the platform does not sell hardware |
| Commission / Partner fee | **Proposed decision P-5** (Section 13.1) |

### 5.11 Warranty, insurance and support (new in v3.1)

| Topic | Rule |
|---|---|
| Workmanship warranty | Work done through the platform is guaranteed for **30 days** (proposal P-8): a repeat of the same fault is fixed by the same Partner at no labour charge. The 7-day reopen in 5.8 is the quick path within this |
| Device (OEM) warranty | If the device is under manufacturer warranty (date captured at setup), the Engineer is shown this and advises the customer to use the manufacturer's service; Partner installation work never voids it knowingly |
| Insurance | Partners must hold public-liability insurance covering damage at customer premises and accident cover for Engineers (working at height, electrical work); certificate uploaded with documents |
| Customer support | Helpline (Mon – Sat 8 am – 8 pm, English, Tamil, Hindi; Critical 24 × 7 on-call), in-app support ticket, email. Support tickets have their own response targets: first reply in 4 business hours |
| Partner support | Same channels plus a Partner WhatsApp group per city for operational notices |

---

## 6. Service Request Statuses

```mermaid
stateDiagram-v2
  [*] --> Created
  Created --> Searching
  Searching --> Accepted
  Searching --> Unassigned
  Unassigned --> Accepted: Admin assigns
  Unassigned --> Searching: retry
  Accepted --> EngineerAssigned
  Accepted --> Searching: Partner releases
  EngineerAssigned --> Searching: Partner releases
  EngineerAssigned --> OnTheWay
  OnTheWay --> EngineerAssigned: trip aborted
  OnTheWay --> Reached
  Reached --> InProgress
  Reached --> OnHold: customer not available
  InProgress --> OnHold
  OnHold --> OnTheWay: revisit
  InProgress --> PendingConfirmation
  PendingConfirmation --> OnHold: customer says not fixed
  PendingConfirmation --> Completed
  Completed --> Closed
  Closed --> Reopened
  Reopened --> EngineerAssigned: same Partner
  Reopened --> Searching: other Partners
  Created --> Cancelled
  Searching --> Cancelled
  Unassigned --> Cancelled
  Accepted --> Cancelled
  EngineerAssigned --> Cancelled
  OnTheWay --> Cancelled
  Reached --> Cancelled
  OnHold --> Cancelled
  Closed --> [*]: after 7-day reopen window
  Cancelled --> [*]
```

Not drawn, to keep the diagram readable: Admin can **move a request to another Partner** from Accepted, Engineer Assigned, On the Way or On Hold (it returns to Accepted under the new Partner). The full rule table is in document 02, Section 9.

| Status | Business meaning | Customer sees |
|---|---|---|
| Created | Customer submitted the request | Request received |
| Searching | Platform is offering it to suitable Partners | Finding a service engineer |
| Unassigned | No Partner accepted or none was found; Admin is acting | Finding a service engineer |
| Accepted | A Partner accepted and is responsible | Service team assigned |
| Engineer Assigned | Partner selected a verified Engineer | Engineer details and visit time |
| On the Way | Engineer is travelling | Engineer on the way |
| Reached | Engineer is at the site | Engineer arrived |
| In Progress | Work has started | Work in progress |
| On Hold (new) | Waiting for parts, revisit or customer | Waiting — with reason and next date |
| Pending Confirmation (new) | Engineer submitted completion; waiting for Customer OTP | Please confirm completion |
| Completed | Work and verification are finished | Completed — please rate |
| Closed | Feedback received, or 72-hour closure period after Completed ended | Closed |
| Cancelled | Cancelled under the allowed process | Cancelled |
| Reopened | Problem returned after closure | Reopened |

**Flags (shown alongside any status, not separate statuses):** Overdue · Escalated · Disputed (open complaint, process in 5.8) · Reminder sent.

**Key point:** Accepted, Completed and Closed are different. A Partner accepting a request does **not** mean the Customer's problem is fixed.

---

## 7. What Each Role Can See

| Information | Admin | Partner | Engineer | Customer |
|---|---|---|---|---|
| All Partners | Yes | No | No | No |
| Own company details | Yes | Yes | Limited (company name only) | **No** |
| Partner financial details | Verification Officer and Super Admin only | Owner only | No | No |
| Customer records | Yes | Requests they accepted | Assigned jobs only | Own records |
| Customer contact and exact address | Yes | **Only after accepting** | Assigned jobs | Own details |
| Request details before acceptance | Yes | Area, distance, service and issue only | No | Own requests |
| Engineer details | Yes | Own Engineers | Own profile | Photo, first name and Engineer ID |
| All service requests | Yes | Own and offered | Assigned | Own |
| Reports | Platform-wide | Own performance | Own job history | Own service history |
| Audit log | Super Admin | No | No | No |

### 7.1 Customer privacy rule

- Customer screens never show the Partner company's name, owner details or company phone number.
- The Customer sees the platform brand, request number, Engineer photo, first name and Engineer ID, live status and the platform support contact.
- The Partner receives Customer and site details **only after accepting**. The assigned Engineer receives only what is needed for that job.
- **Phase 2:** masked calling, so the Engineer and Customer can call each other without seeing real phone numbers.

### 7.2 Why this matters to the business

Hiding Partner identity protects the platform brand and reduces the risk of Partners taking customers off-platform. The Partner agreement should also include a **non-solicitation clause**.

---

## 8. Management Dashboard

### 8.1 Partner network

- Total registered Partners; applications waiting for approval and average approval time.
- Approved, rejected, suspended and inactive Partners.
- Partners and verified Engineers by state, district and pincode.
- Financial tier distribution and upcoming re-verifications.

### 8.2 Service operations

- Total requests; new, searching, unassigned, active, on hold, completed and overdue.
- Requests by state, district, pincode, service type and issue.
- Average time to acceptance, to engineer on site and to completion.
- Requests needing Admin action **right now** (live list).

### 8.3 Partner performance (scorecard)

| Measure | Definition |
|---|---|
| Acceptance rate | Offers accepted ÷ offers received |
| Response time | Average minutes from offer to accept or reject |
| On-time arrival | Visits reached within the SLA ÷ all visits |
| First-visit fix rate | Requests completed in one visit ÷ all completed |
| Reopen rate | Requests reopened within 7 days ÷ all closed |
| Customer rating | Average stars from customers |
| Releases and escalations | Count per month |
| Complaints | Upheld complaints ÷ completed requests |

**Performance score (v3.1 definition):** a 0 – 100 score updated nightly over the last 90 days = 25% on-time arrival + 20% customer rating + 15% acceptance rate + 15% first-visit fix + 10% response time + 10% (1 − reopen rate) + 5% (1 − release/escalation rate). Partners with fewer than 10 completed requests show "New".

**Proposed actions by score (for approval, configurable):**

| Score | Action |
|---|---|
| ≥ 80 for 3 months | Eligible to move up a tier (if financials allow) |
| 60 – 79 | Normal |
| 50 – 59 | Warning and improvement plan; ranking reduced |
| < 50 for 2 months, or 3 upheld serious complaints | Suspension review by Operations Manager; may move down a tier |

### 8.4 Coverage intelligence

- Map of covered and uncovered pincodes.
- Areas with high customer demand but few Partners (where to recruit next).
- Requests that went Unassigned, by location.

---

## 9. Important Business Rules

1. Only approved and active Partners with at least one verified Engineer can receive new requests.
2. Partners receive requests only for locations and service categories they support, within their tier limits.
3. A request has only one confirmed Partner at a time.
4. If several Partners accept at the same moment, only the first valid acceptance is confirmed.
5. A Partner must assign a verified Engineer before field work begins.
6. An Engineer can access only jobs assigned to them.
7. Customer contact and address are disclosed only to the accepting Partner and the assigned Engineer.
8. Customer screens never reveal Partner company identity or direct contact information.
9. Completion requires evidence (photos and notes) and Customer confirmation, or the approved fallback.
10. Every status change and Admin decision is recorded: who, what, when and why.
11. If no Partner accepts, the request is immediately visible to Admin.
12. Delayed requests follow the approved reminder and escalation policy.
13. Financial information stays restricted to authorised users; every view is recorded.
14. Status rules are enforced by the platform; no user can jump a request to an invalid status.
15. Personal data is collected only with consent and kept only for the approved retention period.
16. Work above the visit charge needs the Customer's approval of an itemised quote before it starts.
17. Engineers never record customer DVR/NVR passwords and never take footage off site.

---

## 10. Data Protection and Compliance (new in v3)

| Area | What we will do |
|---|---|
| Digital Personal Data Protection (DPDP) Act 2023 and DPDP Rules 2025 | Consent notice at sign-up, purpose-limited data use, rights to access, correct and erase, grievance contact, breach-reporting process. The Rules' obligations come into force in phases; most are expected to apply around our version 1 launch (mid-2027), so they are built from day one. **Breach reporting:** affected users informed without delay; the Data Protection Board informed promptly and a detailed report within 72 hours. Retention periods are set in document 02 §11.3. *Legal to confirm the exact dates and wording.* |
| Partners and Engineers handling customer data | Partners act on the platform's behalf for customer data: the Partner agreement includes data-processing terms (use only for the job, no copies, delete after the job, report any leak within 6 hours) |
| ID documents | Aadhaar stored masked (last 4 digits only); full ID images visible only to Verification Officers; photos that may capture people or screens are used only as job evidence |
| Cyber-security incidents (CERT-In directions, 2022) | Reportable cyber incidents reported to CERT-In **within 6 hours** of noticing them; a named point of contact registered with CERT-In; security logs kept **180 days in India**; all systems time-synchronised (NTP). Runbook in document 03 §14 |
| Consumer Protection (E-Commerce) Rules 2020 | Applies because customers book services through our platform. Requires a **Grievance Officer** named on the website and app (acknowledge in 48 hours, resolve within 1 month — process in 5.8), clear cancellation and refund terms, prices shown before booking (5.10), no dark patterns, and **details of the service provider made available to the customer**. The last point conflicts with hiding Partner identity → **proposal P-1** (Section 13.1). *Legal to confirm.* |
| GST | v1: the Partner invoices the customer under its own GSTIN (5.10). When the platform starts collecting payments (phase 2), check e-commerce operator obligations (TCS under GST, TDS under section 194-O of the Income-tax Act) and e-invoicing thresholds. *Finance to confirm.* |
| Data in India | All production databases, files and backups in AWS Mumbai and Hyderabad. Some services used by the apps process limited data outside India (push notifications and crash reports by Google Firebase, Google Maps, content delivery network caches); this is disclosed in the privacy notice |
| SMS rules (TRAI DLT) | Company, sender headers and message templates registered on the DLT platform before OTP and alert SMS can be sent; links and call-back numbers used in SMS must be whitelisted; transactional and service messages kept in the right consent category |
| WhatsApp messages | Only Meta-approved message templates, and only to users who opted in (opt-in time and source recorded) |
| Credit and bank checks | Only with the Partner's recorded consent, through a licensed credit-information provider |
| Engineer on customer premises | Verified Engineer identity shown to Customer; conduct rules (Section 2.4); Partner agreement covers conduct, liability and insurance |
| Audit | Admin actions, data exports and financial-document views are logged and kept for at least 3 years (proposed), in a form that cannot be altered |

---

## 11. Technology in Plain English

Details are in document 02 (Technical System Design) and document 03 (AWS Deployment).

| What | Technology | Why it was chosen |
|---|---|---|
| Websites (Admin, Partner, Customer) | **Next.js** (React, TypeScript / JavaScript) | Fast, secure, search-engine friendly, widely used |
| Mobile apps (Android and iPhone) | **Flutter** (Dart language) | One codebase for both phone platforms |
| Main backend (business rules) | **NestJS** (TypeScript, Node.js) | Structured, secure, same language as the websites |
| Data and document service | **Python** with **FastAPI** | Best for reading documents, data imports, reports and future AI features. **Proposal P-2:** start it in phase 2 and do these jobs in NestJS for version 1 (smaller team, fewer moving parts) |
| Database | **PostgreSQL** with **PostGIS** | Reliable, and handles maps, distances and areas natively |
| Live updates | **WebSocket** (Socket.IO) | Partners see new requests instantly; Customers see live status |
| Messages from other services | **Webhooks** | SMS delivery, verification results and payments report back to us automatically |
| API documentation | **Swagger / OpenAPI** | Every API documented and testable; mobile and web code generated from it |
| Notifications | Firebase push, SMS (MSG91), email (Amazon SES), WhatsApp | Reach users on the right channel |
| Hosting | **Amazon Web Services (AWS)**, Mumbai | Secure, scalable, pay-as-you-grow, data stays in India |

```mermaid
flowchart LR
  U["Customers, Partners,<br/>Engineers, Admin"] --> APPS["Next.js websites<br/>Flutter apps"]
  APPS --> API["NestJS platform<br/>business rules"]
  API --> DB[("PostgreSQL + PostGIS")]
  API --> PY["Python FastAPI<br/>documents and reports"]
  API --> LIVE["WebSocket<br/>live updates"]
  API --> MSG["SMS, email, push,<br/>WhatsApp"]
  EXT["SMS, verification,<br/>payment providers"] -- "webhooks" --> API
  subgraph AWS["Hosted on AWS Mumbai"]
    API
    DB
    PY
    LIVE
  end
```

---

## 12. Delivery Plan Summary

Full plan in document 04.

| Stage | Main outcome | Weeks (recommended team) |
|---|---|---|
| 0. Requirement confirmation and design | Approved business rules, screen designs, technical design | 1 – 2 |
| 1. Foundation | Secure login, roles, AWS environments, automatic deployment | 3 – 4 |
| 2. Partner onboarding | Registration, documents, verification, Admin approval, coverage | 5 – 7 |
| 3. Customer and requests | Sites, devices, request creation and tracking | 8 – 10 |
| 4. Matching and field service | Dispatch, acceptance, Engineer app, OTP completion, reminders | 11 – 14 |
| **MVP pilot** | One pilot city, selected Partners | **Weeks 15 – 18** |
| 5. Admin operations and reports | Control centre, dashboards, coverage gaps, financial tiers | 15 – 17 |
| 6. Customer app and iPhone release | Customer app, multi-language, polish | 18 – 20 |
| 7. Testing and hardening | Security and load testing, user acceptance | 21 – 23 |
| 8. Launch | Production go-live, support (training happens before the pilot, in week 14) | 24 — go-live Monday 21 June 2027 |

**What the pilot has and does not have:** the pilot runs with the basic Admin tools needed to operate safely — manual assignment, reassignment, cancellation and complaint logging are pulled forward into phase 4 (document 04). Full dashboards, Tamil/Hindi and the iPhone Customer app arrive after the pilot. Pilot customers use the Customer web portal and the Android app.

**Recommended team:** about **10 full-time equivalent people (11 named roles)** — product owner, tech lead, 2 backend, 2 web, 2 Flutter, 1 QA, plus a UI/UX designer and a DevOps engineer. With a smaller team of 4 developers, version 1 takes about 34 – 38 weeks (MVP about week 20).

---

## 13. Decisions Required from Management

Each decision has a **recommended default** so the project can start immediately; management can approve or change it.

| No. | Decision | Recommended default | Why it matters |
|---|---|---|---|
| 1 | Customers: individuals, businesses or both? | Both. Business customers with many users in phase 2 | Registration and request process |
| 2 | Services included? | Repair and maintenance plus installation in v1; AMC in phase 2 | Service categories and Partner capability |
| 3 | How Partners define coverage? | Pincode list and radius in v1; map polygon in phase 2 | Matching accuracy and effort |
| 4 | Who gets the request? | First valid acceptance wins; Admin can assign manually | Dispatch policy |
| 5 | Distance groups and response windows? | 10 / 25 / 50 km with 10 / 15 / 20 minutes; up to 5 Partners per wave | Speed of allocation |
| 6 | Mandatory Partner documents? | GST, PAN, registration or Udyam, owner ID, address proof, bank proof, 2 years ITR | Approval quality |
| 7 | What do tiers A, B, C control? | Maximum open requests and maximum coverage radius | Risk control |
| 8 | When do the no-action reminder and escalation timers start? | From the last meaningful action on an active request; thresholds by priority (5.7) | Reminder accuracy |
| 9 | Do nights, weekends and holidays count? | Business hours (8 am – 8 pm, Mon – Sat) except Critical priority, which runs 24 × 7 | Fair SLA |
| 10 | Keep Partner identity hidden after completion? | Yes on screens and messages — **but see proposal P-1**: consumer rules may require the Partner's details to be available to the customer | Brand protection vs legal duty |
| 11 | OTP at arrival, completion or both? | Completion OTP mandatory; arrival OTP optional per customer | Proof of service |
| 12a | How does the platform earn? (commission or subscription) | Decide before the pilot — see proposal P-5 | Business viability |
| 12b | In-app customer payments? | Phase 2 (Razorpay); v1 cash/UPI at site recorded in the app (5.10) | Scope and timeline |
| 12c | Who invoices the customer? | The Partner, under its GSTIN, with a platform-generated invoice PDF | GST compliance |
| 12d | Partner payouts and settlement? | Phase 2 (Razorpay Route), only when the platform collects payments | Finance operations |
| 12e | Security deposit from Partners? | Not in v1 | Partner onboarding friction |
| 13 | Languages for first release? | English at MVP; Tamil and Hindi in mobile apps by v1 | Usability |
| 14 | Hosting provider and region? (new) | AWS Mumbai, backups in AWS Hyderabad | Cost, security, data residency |
| 15 | If customer does not confirm completion? (new) | Auto-close after 72 hours if evidence exists and no complaint | Avoid requests stuck open |
| 16 | Engineer verification level? (new) | Photo and government ID uploaded by Partner; Admin spot-checks | Customer safety and trust |
| 17 | Cancellation and reschedule rules? (new) | As in Section 5.9; visit charge from the rate card (5.10) when the Engineer is already on the way or at the site | Fairness to Customer and Partner |
| 18 | Pilot city and pilot Partners? (new) | One city with 10 – 20 Partners for 4 weeks before national launch. **Go / no-go for national rollout:** median acceptance < 30 min; on-site SLA ≥ 85%; rating ≥ 4.0; no open critical defects; no data incident; ≥ 70% of pilot Partners active weekly | Lower launch risk |

### 13.1 Proposed changes from review round 2 (v3.1 — need approval by week 2)

These change a business rule or the architecture, so they are **not yet applied** to the design. Each has a recommendation.

| # | Proposal | Recommendation | Why |
|---|---|---|---|
| P-1 | **Partner identity disclosure.** Consumer Protection (E-Commerce) Rules expect the customer to be able to get the service provider's name, address and contact details | Keep Partner identity off the main screens and messages, but show the Partner's legal name and GSTIN on the invoice and on a "Service provider details" link; keep non-solicitation in the agreement. Get a legal opinion in week 2 | Avoids a legal conflict while still protecting the brand in daily use |
| P-2 | **Start the Python data service in phase 2** (technical proposal T-1) | Approve: do document reading, exports and pincode import in NestJS for v1 | One less technology for a 2-person backend team; fewer things to run |
| P-3 | **Technology versions** (T-2 – T-4): Valkey only, PostgreSQL 18, newest Node.js LTS at sprint 0 | Approve; tech lead confirms versions in sprint 0 | Longer support life, lower cache cost |
| P-4 | **Pull basic Admin tools into the MVP**: manual assignment, reassignment, cancel and complaint logging before the pilot | Approve (already reflected in document 04) | The pilot cannot run safely without them |
| P-5 | **Commercial basics in v1**: rate card, visit charge, quote approval, Partner invoice (5.10); platform fee model = **commission per completed job (e.g. 10 – 15%) invoiced monthly to Partners**, or a monthly subscription | Approve the 5.10 basics; choose commission or subscription before week 10 | Without it the platform has no revenue and no control of pricing disputes |
| P-6 | **Priority-based reminder and escalation timers** (5.7) instead of fixed 24 h / 48 h | Approve | Fixed 24 h / 48 h is far too slow for Critical (4 h on site) |
| P-7 | **Police verification** (or background check) for Engineers within 60 days of joining | Approve for v1 | Engineers enter homes and offices; strongest trust signal for customers |
| P-8 | **30-day workmanship warranty** (5.11) and mandatory Partner insurance | Approve | Customers expect a guarantee; protects the platform from damage claims |

---

## 14. Key Risks (summary)

Full register in document 04.

| Risk | Impact | How we handle it |
|---|---|---|
| Not enough Partners in an area | Requests go unassigned | Coverage-gap report guides recruitment; Admin manual assignment |
| Partners accept but do not act | Customer waits | Reminders, escalation, reassignment and performance score |
| Partners take customers off-platform | Revenue and brand loss | Hidden Partner identity, masked calling (phase 2), agreement clause |
| Fake completion | Poor service, disputes | Location check, before/after photos, customer OTP |
| Sensitive data leak | Legal and reputational damage | Role-based access, encryption, audit logs, security testing |
| Scope keeps growing | Delay | Approved scope per phase; changes go to the next phase |
| Cash paid at site with no record | Pricing disputes, off-platform jobs, no revenue | Rate card, in-app quote approval and payment record (5.10); online payments in phase 2 |
| Engineer misconduct or theft at customer premises | Safety, brand and legal damage | Verified identity, police verification (P-7), conduct rules, complaint process, Partner liability and insurance |
| Partners leave after a few months | Coverage gaps | Fair dispatch, fast payment of fees, scorecard rewards, continuous recruitment from the coverage-gap report |
| Hiding Partner identity conflicts with consumer rules | Legal notice, penalty | Proposal P-1 and legal opinion in week 2 |
| No one available for Critical requests at night | SLA breach, angry business customers | 24 × 7 on-call rota for the operations desk, or offer Critical priority only in business hours until staffing exists |
| Dependence on one KYB provider | Onboarding stops if it fails | Manual review path (5.1 step 8); contract with an exit clause; second provider evaluated |

---

## 15. How to Present This to Management (10 minutes)

1. **What are we building?** A central platform that connects customers who need CCTV service with verified service partners across India.
2. **Who uses it?** Our Admin team manages the network, Partners accept requests, their verified Engineers do the work, and Customers raise and track requests.
3. **How do we control quality?** Partners are verified (company, documents, financials) and approved before receiving work. Engineers are verified too. Every job needs photo proof and customer OTP.
4. **How does a customer get service?** The customer raises a request with site, device and issue. The platform offers it to approved nearby partners, best first.
5. **How is the job completed?** One partner accepts, assigns an engineer, the engineer completes the work with evidence and the customer confirms.
6. **What if nobody responds?** Offers expire in minutes and move to the next group, then to Admin. Active jobs get reminders and escalation based on priority — within 1 – 2 hours for Critical, 24 – 48 hours for Normal.
7. **How is data protected?** Customers never see partner details; partners see customer details only after accepting; financial data is restricted and audited; data stays in India.
8. **What does it run on?** Next.js websites, Flutter mobile apps, a NestJS and Python backend, PostgreSQL database — hosted on AWS Mumbai.
9. **What do we need from management?** Approval of the 18 decisions and 8 proposed changes, the pilot city, the team and the budget.
10. **What does management gain?** Live visibility of the partner network, customer demand, service progress, delays, coverage gaps and partner performance.

**Closing message:** the objective is not just another ticketing application. It is a managed, verified and measurable CCTV service network across India.

---

## 16. Glossary

| Term | Meaning |
|---|---|
| Service request / ticket | A customer's request for CCTV service. "Ticket" is the technical name |
| Partner | Registered CCTV service company (vendor) |
| Engineer | Field technician employed by a Partner |
| Coverage | Area where a Partner provides service (pincodes or radius) |
| Wave | A group of Partners offered a request at the same time |
| SLA | Service Level Agreement: promised time for each stage |
| Tier | Financial category (A, B, C) that sets a Partner's limits |
| OTP | One-time password sent to the customer to confirm a visit or completion |
| KYB | Know Your Business: verification of a company's documents |
| DPDP | India's Digital Personal Data Protection Act 2023 |
| DLT | TRAI's registration system for commercial SMS in India |
| MVP | Minimum Viable Product: the first usable version for a pilot |
