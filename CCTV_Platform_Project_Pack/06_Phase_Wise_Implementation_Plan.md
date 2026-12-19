# CCTV Service Partner Network Platform
## Phase-wise Implementation Plan and Checklist · Version 3.1

| | |
|---|---|
| **Document** | 06 — Phase-wise implementation plan, week-by-week checklist |
| **Version / date** | 3.1 · 17 December 2026 |
| **Audience** | Project lead, product owner, delivery team, management |
| **Status** | Working checklist. Dates assume the project starts on **Monday 4 January 2027** |
| **Based on** | Document 04 (plan, sprints, gates, risks), with scope from documents 01 – 03 |

---

## 1. Summary

| Item | Value |
|---|---|
| Total duration | **28 weeks**: 24 weeks build and launch, then 4 weeks hypercare |
| Phases | Phase 0 – 8, plus the Pilot (weeks 15 – 18) and Hypercare (weeks 25 – 28) |
| Sprints | 12 two-week sprints (S0 – S11) |
| MVP ready | End of week 14 — **Friday 9 April 2027** |
| Pilot | Weeks 15 – 18 — **12 April – 7 May 2027**, one city, 10 – 20 partners |
| Version 1 go-live | **Monday 21 June 2027** (latest 28 June with the reserve week) |
| Hypercare ends | Week 28 — **Friday 16 July 2027** |
| Team | About 10 full-time equivalents (11 people) — document 04 §3 |
| Sign-off gates | G1 week 2 · G2 week 4 · G3 week 14 · G4 week 18 · G5 week 23 · G6 week 28 |

**How to use this document:** tick each `[ ]` box when the item is done. A phase is complete only when every item under **Must be complete** is ticked and the gate is signed.

---

## 2. Timeline at a Glance

| Phase | Weeks | Dates (Mon – Fri) | Sprint | Gate at end |
|---|---|---|---|---|
| Pre-start | Before week 1 | 17 Dec 2026 – 1 Jan 2027 | — | — |
| 0. Discovery and design | 1 – 2 | 4 Jan – 15 Jan | S0 | **G1** Scope and design approved |
| 1. Foundation | 3 – 4 | 18 Jan – 29 Jan | S1 | **G2** Foundation ready |
| 2. Partner onboarding | 5 – 8 | 1 Feb – 26 Feb | S2, S3 | — |
| 3. Customer and requests | 9 – 10 | 1 Mar – 12 Mar | S4 | — |
| 4. Dispatch and field service | 11 – 14 | 15 Mar – 9 Apr | S5, S6 | **G3** MVP ready |
| Pilot (one city) | 15 – 18 | 12 Apr – 7 May | S7, S8 | **G4** Pilot go / no-go |
| 5. Admin operations and reports | 15 – 18 | 12 Apr – 7 May | S7, S8 | — |
| 6. Customer app, iOS, languages | 19 – 20 | 10 May – 21 May | S9 | — |
| 7. Hardening and UAT | 21 – 23 | 24 May – 11 Jun | S10, S11 (part) | **G5** Launch readiness |
| 8. Launch | 24 | 14 Jun – 18 Jun; go-live Mon 21 Jun | S11 | **Version 1 live** |
| Hypercare | 25 – 28 | 21 Jun – 16 Jul | — | **G6** Hypercare exit |

```mermaid
gantt
  title Delivery plan - start 4 Jan 2027
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Build to MVP
  Phase 0 Discovery and design    :p0, 2027-01-04, 14d
  Phase 1 Foundation              :p1, after p0, 14d
  Phase 2 Partner onboarding      :p2, after p1, 28d
  Phase 3 Customer and requests   :p3, after p2, 14d
  Phase 4 Dispatch and field      :p4, after p3, 28d
  MVP ready                       :milestone, m1, after p4, 0d
  section Pilot and version 1
  Pilot in one city               :p5a, after p4, 28d
  Phase 5 Admin operations        :p5, after p4, 28d
  Phase 6 Customer app and iOS    :p6, after p5, 14d
  Phase 7 Hardening and UAT       :p7, after p6, 21d
  Phase 8 Launch                  :p8, after p7, 7d
  Version 1 live                  :milestone, m2, after p8, 0d
  Hypercare                       :p9, after p8, 28d
```

---

## 3. Pre-start (before 4 January 2027)

**Goal:** remove the blockers that would stop week 1.

- [ ] Sponsor approves the indicative budget (document 04 §13) or a first tranche
- [ ] Team confirmed and available from 4 January: product owner, tech lead, 2 backend, 2 web, 2 Flutter, 1 QA, designer, DevOps (risk 19)
- [ ] Laptops, GitHub organisation, design tool, chat and email accounts ready for every team member
- [ ] 60-minute management review booked in week 1, covering the 18 decisions and proposals P-1 – P-8 (document 01 §13, §13.1)
- [ ] Owners named for the external registrations: D-U-N-S, Apple and Google developer accounts, DLT, domain, KYB shortlist
- [ ] Legal asked for an opinion on Partner identity disclosure (P-1); CERT-In point of contact named

**Must be complete:** team and budget confirmed. If not, every date below moves by the same delay.

---

## 4. Phase 0 — Discovery and Design (weeks 1 – 2, 4 – 15 January)

**Goal:** everyone agrees what is being built and how. **Sprint:** S0.

### Week 1 (4 – 8 January)
- [ ] Kick-off: walk through the design pack (documents 01 – 05) with the whole team
- [ ] Management review held; decisions 1 – 4, 10, 12 and 14 and proposals P-1 – P-8 signed or defaults accepted
- [ ] Start the D-U-N-S number, Apple Developer and Google Play organisation registrations
- [ ] Start DLT registration (entity, sender IDs, templates) through the SMS provider
- [ ] Shortlist 2 KYB providers and request quotes and sandbox access
- [ ] DevOps: set up AWS Control Tower (log-archive and audit accounts), the `cctv-nonprod` and `cctv-prod` accounts, IAM Identity Center with MFA, budgets
- [ ] Designer starts wireframes for the 4 key journeys: partner registration, request creation, partner accept and assign, engineer completion
- [ ] Tech lead: monorepo skeleton and first CI pipeline

### Week 2 (11 – 15 January) — note Pongal holiday
- [ ] Clickable prototype of the 4 key journeys reviewed by the product owner and operations
- [ ] Design system (colours, type, components) agreed for web and mobile
- [ ] LLD: first Prisma schema and OpenAPI skeleton committed
- [ ] Technology versions confirmed (Node LTS, PostgreSQL 17 or 18, Valkey — proposals T-3, T-4)
- [ ] Python data service decision taken (T-1 / P-2)
- [ ] Backlog for S1 – S3 written with acceptance criteria
- [ ] Pilot city shortlist prepared by operations

**Deliverables:** signed decisions, prototype, design system, LLD skeleton, AWS accounts, registrations in progress.

**Must be complete (G1 — signed by sponsor and product owner):**
- [ ] All 18 decisions and P-1 – P-8 approved, or defaults accepted
- [ ] Prototype of the key journeys accepted
- [ ] AWS accounts live; D-U-N-S and DLT applications submitted

**Watch:** risk 1 (decisions delayed), risk 6 (external lead times), risk 19 (team availability).

---

## 5. Phase 1 — Foundation (weeks 3 – 4, 18 – 29 January)

**Goal:** a secure base on which every later feature is built. **Sprint:** S1.

### Week 3 (18 – 22 January)
- [ ] CI/CD: lint, type check, tests, OpenAPI diff, secret scan, image build to ECR
- [ ] Terraform: network, security and data stacks for the dev environment
- [ ] Backend: auth module (mobile OTP, password + 2FA), users, roles, sessions with refresh-token rotation
- [ ] Backend: audit log, master data tables (categories, issue types, SLA and dispatch policies, holidays)
- [ ] Web: Admin and Portal app shells with login
- [ ] Mobile: Customer and Partner & Engineer app shells with OTP login
- [ ] External security consultant: threat-model review
- [ ] Legal: privacy policy, terms and partner agreement drafting started

### Week 4 (25 – 29 January)
- [ ] RBAC + CASL policies; PostgreSQL row-level security on partner-scoped tables
- [ ] Pincode ETL: all-India pincode table loaded in dev
- [ ] Staging environment created with Terraform
- [ ] QA: test plan and test-case structure written
- [ ] **KYB provider contract signed** (needed before S2)
- [ ] Pilot city chosen by the sponsor (decision 18)

**Deliverables:** dev and staging environments, pipelines, login for all roles, roles and permissions, audit, master data.

**Must be complete (G2 — signed by tech lead):**
- [ ] Users of all 4 roles can log in on dev (web and app)
- [ ] Every merge deploys to dev automatically; staging exists
- [ ] Security baseline in place: MFA, no long-lived keys, secrets in Secrets Manager, CloudTrail and GuardDuty on
- [ ] KYB contract signed; pilot city chosen

**Watch:** risk 11 (key-person dependency), risk 20 (capacity).

---

## 6. Phase 2 — Partner Onboarding (weeks 5 – 8, 1 – 26 February)

**Goal:** a partner can apply, be verified and be approved end to end. **Sprints:** S2, S3.

### Week 5 (1 – 5 February)
- [ ] Partner registration steps 1 – 2 (company details, documents) on Partner web
- [ ] File upload with presigned POST, malware scan (GuardDuty) and magic-byte check
- [ ] KYB integration: GST, PAN, MCA/Udyam, bank checks (sandbox)

### Week 6 (8 – 12 February)
- [ ] Registration steps 3 – 4 (financials with consent, services and areas)
- [ ] Inbound KYB webhooks through the outbox, with unique event IDs
- [ ] Application status page and "respond to Admin questions"
- [ ] **Operations starts recruiting pilot partners** in the pilot city (risk 29)

### Week 7 (15 – 19 February)
- [ ] Admin verification queue: review, approve, reject, request information
- [ ] Financial review screen with figures read from PDFs (Textract) and manual entry
- [ ] Tier assignment (A, B, C) and limits

### Week 8 (22 – 26 February)
- [ ] Coverage by pincode and radius (with precomputed coverage area)
- [ ] Engineers: add, upload photo and ID (Aadhaar masked), verification
- [ ] Document-expiry job and renewal reminders
- [ ] Partner agreement, operating procedures and rate card drafted (operations + legal)
- [ ] QA: end-to-end test "apply → approved → coverage → engineer" automated

**Deliverables:** registration, verification, approval, tiers, coverage, engineers.

**Must be complete:**
- [ ] A real test partner can apply, pass checks (or manual review), be approved, set coverage and add a verified engineer
- [ ] A failed or unavailable KYB check goes to manual review, never auto-reject
- [ ] Financial documents visible only to the Verification Officer and Super Admin; every view audited

**Watch:** risk 7 (KYB provider down), risk 22 (OCR accuracy).

---

## 7. Phase 3 — Customer and Requests (weeks 9 – 10, 1 – 12 March)

**Goal:** a customer can register, add a site and raise and track a request. **Sprint:** S4.

### Week 9 (1 – 5 March)
- [ ] Customer sign-up (OTP), profile, sites with map pin, site contacts, devices
- [ ] Request creation: service type, issue, priority questions, preferred time, photos
- [ ] Rate card shown before booking

### Week 10 (8 – 12 March)
- [ ] Request timeline and statuses as the customer sees them
- [ ] Notifications: push (FCM), SMS (DLT templates), email (SES)
- [ ] WebSocket live updates (rooms, permission checks)
- [ ] Pilot partner list confirmed (≥ 10 partners applied — risk 29)
- [ ] Privacy policy, terms and consent texts ready from legal

**Deliverables:** customer web journey, request creation and tracking, notifications, live updates.

**Must be complete:**
- [ ] A customer can raise a request and see it update live on web and app
- [ ] Customer screens never show partner identity (contract test passes)
- [ ] DLT SMS templates approved for OTP and alerts

---

## 8. Phase 4 — Dispatch and Field Service (weeks 11 – 14, 15 March – 9 April)

**Goal:** the full journey works — this is the **MVP**. **Sprints:** S5, S6.

### Week 11 (15 – 19 March)
- [ ] Dispatch engine: eligibility query, ranking, waves (10 / 25 / 50 km)
- [ ] Atomic accept with capacity and status checks; offer countdown on Partner web and app

### Week 12 (22 – 26 March)
- [ ] Engineer assignment, partner release, change engineer
- [ ] **Basic Admin tools (P-4):** unassigned queue, manual assignment, reassignment, cancel
- [ ] External security review of auth and dispatch (risk 23)
- [ ] Load test: 50 partners accepting the same ticket → exactly one winner

### Week 13 (29 March – 2 April)
- [ ] Engineer app field flow: On the Way, Reached (location check), In Progress, On Hold
- [ ] Before/after photos, parts, itemised quote approval by the customer
- [ ] Offline outbox with expected-status sync (photos never discarded)
- [ ] Completion OTP and confirmation; 72-hour auto-complete rule
- [ ] **Runbooks** (deploy, restore, incident, CERT-In) and **training material** ready
- [ ] Production (lean) environment created; alarms routed to on-call

### Week 14 (5 – 9 April)
- [ ] SLA engine: priority-based reminders and escalation, On Hold pause, 5-minute sweeper
- [ ] Complaint logging and Disputed flag
- [ ] **Pilot training** for the Admin team, pilot partners and engineers
- [ ] On-call rota agreed; Android app on Play closed testing for pilot users
- [ ] QA: critical scenarios 1 – 20 (document 02 §18) run on staging

**Deliverables:** dispatch, acceptance, engineer app, OTP completion, SLA reminders, basic Admin tools, pilot production environment.

**Must be complete (G3 — signed by product owner):**
- [ ] Full journey on staging: request → waves → one partner accepts → engineer → photos → OTP → closed
- [ ] Unassigned requests reach Admin; Admin can assign, reassign, cancel and log complaints
- [ ] Priority reminders and escalations work
- [ ] Offline engineer flow works and syncs in order without duplicates
- [ ] Monitoring, alarms and backups active on pilot production
- [ ] Pilot users trained; runbooks and on-call in place

**Watch:** risk 4 (poor network), risk 5 (double acceptance), risk 15 (OTP SMS not delivered).

---

## 9. Pilot (weeks 15 – 18, 12 April – 7 May)

**Goal:** prove the platform with real customers in one city. **Runs in parallel with Phase 5**; about 20% of team capacity is reserved for pilot support.

### Week 15 (12 – 16 April) — note Tamil New Year, 14 April
- [ ] Pilot go-live with 10 – 20 approved partners
- [ ] Daily check-in with operations: unassigned requests, delays, complaints
- [ ] Fix-forward process: urgent fixes deployed within 1 day

### Weeks 16 – 17 (19 April – 30 April)
- [ ] Weekly pilot KPI report: acceptance time, on-site SLA, rating, first-visit fix, defects
- [ ] Partner and engineer feedback calls; usability issues logged
- [ ] Night and weekend Critical requests checked (risk 27)

### Week 18 (3 – 7 May)
- [ ] Final pilot report against the decision 18 thresholds
- [ ] Go / no-go meeting with sponsor and operations

**Must be complete (G4 — signed by sponsor and operations):**
- [ ] Median acceptance < 30 minutes
- [ ] On-site SLA ≥ 85%
- [ ] Average rating ≥ 4.0
- [ ] No open critical defect and no data incident
- [ ] ≥ 70% of pilot partners active every week

---

## 10. Phase 5 — Admin Operations and Reports (weeks 15 – 18, 12 April – 7 May)

**Goal:** the operations team can run the network at national scale. **Sprints:** S7, S8.

### Weeks 15 – 16 (12 – 23 April)
- [ ] Request control centre: all requests, filters, live list "needs action now"
- [ ] Overview dashboard with India map and live counters

### Weeks 17 – 18 (26 April – 7 May)
- [ ] Reports and exports (async); coverage-gap and pincode intelligence
- [ ] Partner scorecards, performance score and action thresholds
- [ ] Settings screens: SLA, dispatch, tiers, templates, holidays
- [ ] Customer app build starts (week 17); Customer app screens designed by week 16
- [ ] Pilot fixes merged

**Must be complete:**
- [ ] Operations can monitor, reassign and report without developer help
- [ ] Scorecards calculated nightly and visible to Admin and to each partner

---

## 11. Phase 6 — Customer App, iOS and Languages (weeks 19 – 20, 10 – 21 May)

**Goal:** complete version 1 scope on all platforms. **Sprint:** S9.

### Week 19 (10 – 14 May)
- [ ] Customer Flutter app complete (all customer journeys)
- [ ] iOS builds for both apps; TestFlight internal
- [ ] Reschedule and reopen flows

### Week 20 (17 – 21 May)
- [ ] Tamil and Hindi in both mobile apps (and customer web if approved)
- [ ] Account deletion, privacy disclosures and store listings prepared
- [ ] UAT test cases and tester list ready (product owner + QA)

**Must be complete:**
- [ ] Both apps in store testing (Play closed track, TestFlight) on Android and iOS
- [ ] All version 1 features code-complete

---

## 12. Phase 7 — Hardening and UAT (weeks 21 – 23, 24 May – 11 June)

**Goal:** prove the platform is fast, secure and recoverable. **Sprints:** S10, start of S11.

### Week 21 (24 – 28 May)
- [ ] UAT round 1 starts (entry criteria: document 04 §14)
- [ ] Load test (k6) on production-sized staging: 5,000 sockets, 20 tickets/second burst
- [ ] 8-hour soak test

### Week 22 (31 May – 4 June)
- [ ] **Production scaled up to Multi-AZ** and the final launch sizing
- [ ] Forced RDS failover test and Valkey failover test
- [ ] DR restore test, including a cross-region restore in Hyderabad
- [ ] External penetration test
- [ ] Cutover and rollback plan written

### Week 23 (7 – 11 June)
- [ ] Pen-test findings fixed and retested
- [ ] UAT round 2 (retest and regression)
- [ ] Go-live checklist (document 03 §18.1) worked through
- [ ] CERT-In incident table-top done

**Must be complete (G5 — signed by sponsor, product owner and tech lead):**
- [ ] UAT signed: 100% of critical journeys pass, no open critical/high defect
- [ ] Pen test: no critical or high findings open
- [ ] Failover and restore tests passed
- [ ] Performance targets met (document 02 §17)

**Watch:** risk 23 (late pen-test findings). If G5 slips, use the reserve week (go-live 28 June).

---

## 13. Phase 8 — Launch (week 24, 14 – 18 June; go-live Monday 21 June)

**Goal:** a calm, planned go-live. **Sprint:** end of S11.

- [ ] Mon 14 June: store submissions for release (both apps, both stores)
- [ ] Wed 16 June: **code freeze** — only launch-blocking fixes after this
- [ ] 16 – 18 June: production data checked (pilot data kept in the scaled-up environment)
- [ ] Training refresh for the Admin team and new partners
- [ ] Legal texts and grievance officer details published
- [ ] Fri 18 June: **go / no-go meeting** (no-go criteria: document 04 §15)
- [ ] **Mon 21 June, 10:00 IST: go-live** — stores released, partners and customers informed

**Must be complete:** version 1 live, rollback ready for 4 hours, operations desk and on-call staffed for week 1.

---

## 14. Hypercare (weeks 25 – 28, 21 June – 16 July)

**Goal:** stabilise and hand over to the long-term support model.

### Week 25 (21 – 25 June)
- [ ] Daily health review: errors, latency, queues, unassigned requests, complaints
- [ ] Hotfixes within 1 day for P1 issues

### Weeks 26 – 27 (28 June – 9 July)
- [ ] Weekly KPI review with operations and sponsor
- [ ] Cost review against the AWS budget; plan Savings Plans after 3 months of usage
- [ ] Phase 2 backlog prioritised (payments, AMC, masked calling, polygon coverage)

### Week 28 (12 – 16 July)
- [ ] Support model live: L1 operations, L2 support-of-the-week, L3 development (document 04 §16)
- [ ] Lessons-learned session
- [ ] Hypercare exit report

**Must be complete (G6 — signed by sponsor):**
- [ ] KPIs stable for 2 weeks
- [ ] No open P1 defect
- [ ] Support handover accepted

---

## 15. Weekly Tracking Sheet

Fill in every Friday. Status: **G** = on track · **A** = at risk · **R** = late or blocked.

| Week | Dates | Phase | Planned outcome | Status (G/A/R) | Notes / blockers |
|---|---|---|---|---|---|
| 1 | 4 – 8 Jan | 0 | Kick-off, decisions, AWS accounts, registrations started | | |
| 2 | 11 – 15 Jan | 0 | Prototype, LLD, **G1** | | |
| 3 | 18 – 22 Jan | 1 | CI/CD, auth, dev environment | | |
| 4 | 25 – 29 Jan | 1 | RBAC, pincode ETL, KYB contract, **G2** | | |
| 5 | 1 – 5 Feb | 2 | Registration steps 1 – 2, uploads, KYB | | |
| 6 | 8 – 12 Feb | 2 | Steps 3 – 4, webhooks, pilot recruitment starts | | |
| 7 | 15 – 19 Feb | 2 | Admin verification, financial review, tiers | | |
| 8 | 22 – 26 Feb | 2 | Coverage, engineers, partner end-to-end | | |
| 9 | 1 – 5 Mar | 3 | Customer, sites, devices, request creation | | |
| 10 | 8 – 12 Mar | 3 | Timeline, notifications, WebSocket | | |
| 11 | 15 – 19 Mar | 4 | Dispatch engine, atomic accept | | |
| 12 | 22 – 26 Mar | 4 | Assignment, basic Admin tools, security review | | |
| 13 | 29 Mar – 2 Apr | 4 | Engineer app, offline, OTP, runbooks, pilot production | | |
| 14 | 5 – 9 Apr | 4 | SLA engine, complaints, training, **G3 MVP** | | |
| 15 | 12 – 16 Apr | Pilot + 5 | Pilot go-live, control centre | | |
| 16 | 19 – 23 Apr | Pilot + 5 | Dashboards, pilot KPIs | | |
| 17 | 26 – 30 Apr | Pilot + 5 | Reports, scorecards, Customer app starts | | |
| 18 | 3 – 7 May | Pilot + 5 | Pilot report, **G4** | | |
| 19 | 10 – 14 May | 6 | Customer app, iOS | | |
| 20 | 17 – 21 May | 6 | Tamil and Hindi, store prep, UAT cases | | |
| 21 | 24 – 28 May | 7 | UAT round 1, load and soak tests | | |
| 22 | 31 May – 4 Jun | 7 | Multi-AZ, failover, DR, pen test | | |
| 23 | 7 – 11 Jun | 7 | Pen-test retest, UAT round 2, **G5** | | |
| 24 | 14 – 18 Jun | 8 | Store release, code freeze, go / no-go | | |
| 25 | 21 – 25 Jun | Hypercare | **Go-live Mon 21 Jun**, daily monitoring | | |
| 26 | 28 Jun – 2 Jul | Hypercare | KPI review, fixes | | |
| 27 | 5 – 9 Jul | Hypercare | Cost review, phase 2 backlog | | |
| 28 | 12 – 16 Jul | Hypercare | Support handover, **G6** | | |
