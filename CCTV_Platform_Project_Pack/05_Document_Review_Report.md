# CCTV Service Partner Network Platform
## Document Review Report — What Was Checked and What Changed · Version 3.1

| | |
|---|---|
| **Document** | 05 of 5 — Review of earlier drafts and change log |
| **Version / date** | 3.1 · 17 December 2026 |
| **Audience** | Project lead, management reviewers, anyone who saw the earlier drafts |
| **Purpose** | Show what was reviewed, which problems were found, and how version 3.0 (round 1) and version 3.1 (round 2, Section 6) fix them |

---

## 1. Files Reviewed

| File (in Downloads) | Date | Type | Status after v3.0 |
|---|---|---|---|
| `PROJECT_HLD_LLD.md` and `.txt` (identical) | 7 Dec 2026 | Generic software design template (not CCTV-specific) | **Superseded** — useful conventions kept in document 02 |
| `CCTV Vendor Network Platform - Project Plan, HLD & LLD.md` (Tanglish) and `(1).md` (English), plus PDFs | 7 Dec 2026 | Technical plan: stack, schema, APIs, financial verification, 24/48-hour reminders | **Merged** into documents 02, 03, 04 |
| `CCTV_Vendor_Network_HLD_v2.md` (header says "Version 1.0") | 8 Dec 2026 | Technical HLD: architecture, governance, risks | **Merged** into document 02 |
| `CCTV_Platform_Management_HLD.md` and `.pdf` | 8 Dec 2026 | Management HLD with presentation script | **Superseded** by document 01 |
| `New folder/CCTV_Platform_Management_HLD (1).md` | 9 Dec 2026 | Latest management HLD | **Superseded** by document 01 |
| `New folder/CCTV_Manager_Explanation_Business_Flow.html` | 8 Dec 2026 | Manager presentation page (15-step journey) | **Merged** into document 01 and the pack web page |

The PDFs are exports of the same Markdown files and were not reviewed separately.

---

## 2. Overall Assessment

The earlier drafts had a **strong business foundation**: clear roles, the end-to-end journey, the customer privacy rule, first-acceptance dispatch, configurable waves, financial tiers, a modular monolith and PostgreSQL + PostGIS. These are all kept.

The main problems were:

1. **Too many overlapping versions** with different names and some contradictions.
2. **Real-world operational gaps**: revisits, cancellations, engineer verification, unconfirmed completions.
3. **A few technical correctness issues** in dispatch and timers.
4. **Missing delivery detail**: hosting, deployment, cost, team, realistic timeline.
5. **Compliance gaps** for Indian data-protection and messaging rules.

---

## 3. Findings and Fixes

Severity: **High** = would cause wrong behaviour, data exposure or a blocked launch · **Medium** = important gap · **Low** = clarity or consistency.

| # | Area | Finding | Found in | Fix in v3.0 | Severity |
|---|---|---|---|---|---|
| 1 | Privacy | The partner's "new ticket requests" screen listed customer name, phone and address **before** acceptance, while another section said this data is masked until acceptance | Project Plan 2.2 vs 7.5 | Before acceptance a partner sees only area, distance, service, issue, device type and preferred time; full details after acceptance (`PartnerOfferView`) | High |
| 2 | Dispatch | The accept-lock SQL only checked `partner_id IS NULL`: any partner could accept any open ticket by ID, even one never offered to it, already cancelled or expired | Project Plan 7.2 | Accept also requires status `SEARCHING` and a pending, unexpired offer for that partner (doc 02, 7.2) | High |
| 3 | Timers | 24 h / 48 h "no action" reminders were applied to tickets nobody had accepted, but dispatch waves expire in about 45 minutes — the two rules conflicted | Project Plan 14.1 | Two timer types: **dispatch timers** (minutes) and **service SLA timers** (hours, by priority); no-action timer runs only on active tickets | High |
| 4 | Lifecycle | No status for waiting for parts or a second visit, or for waiting for customer confirmation; multiple visits per ticket not modelled | All drafts | Added **On Hold** and **Pending Confirmation**; `ticket_visits`; Overdue / Escalated / Disputed as flags | High |
| 5 | Safety and trust | Engineers enter customer premises but had no identity verification | All drafts | Engineer photo and ID proof required before receiving jobs; customer sees photo, first name and Engineer ID | High |
| 6 | Compliance | DPDP Act mentioned only briefly; no consent, rights, grievance, breach or retention design; SMS DLT and WhatsApp template rules missing | All drafts | Data protection section (doc 01 §10), retention table (doc 02 §11.3), DLT and template steps (doc 03 §18) | High |
| 7 | Hosting | Hosting was an open question (AWS, Azure or company servers); no environments, deployment, DR or cost | Plan §11, HLD v2 §15 | Full AWS design with costs (document 03) | High |
| 8 | Document control | Six overlapping files; "HLD_v2" file labelled "Version 1.0"; mixed terms (vendor/partner, ticket/request) | All | One numbered pack, version 3.0, glossary | Medium |
| 9 | Partner access | One draft said partner login is enabled only after approval (even only after tier assignment); another expects the partner to update the application when Admin asks | Plan 2.2, 13.1 vs Management HLD 5.1 | Partner can log in during review with limited "application" access; operational features unlock after approval | Medium |
| 10 | Matching | Query ignored service category, capacity, verified engineers and partners already offered; distance only from partner head office | Project Plan 7.2 | Full eligibility rules, weighted ranking, improved PostGIS query (doc 02 §8) | Medium |
| 11 | Reliability | SLA reminders relied only on delayed queue jobs; if Redis lost them, delays would go unnoticed | Project Plan 14.2 | Database is authoritative; 5-minute sweeper catches missed jobs | Medium |
| 12 | Reliability | Notifications triggered directly from code: risk of alerts for rolled-back changes, or lost alerts | Technical drafts | Transactional outbox pattern (doc 02 §6.5) | Medium |
| 13 | Closure | No rule when the customer never confirms completion — tickets could stay open forever | All drafts | Reminders, then auto-close after 72 hours if evidence exists and no complaint (decision 15) | Medium |
| 14 | Operations | No cancellation, reschedule, partner release or "customer not available" flows | All drafts | Rules in doc 01 §5.9 and state machine in doc 02 §9 | Medium |
| 15 | Access control | Admin was a single role, so every admin could see financial documents | All drafts | Admin team roles (Super Admin, Operations, Verification, Support, Viewer); financial data restricted | Medium |
| 16 | Tech stack | Several "A or B" choices left open (Prisma or TypeORM, Recharts or ECharts, S3 or R2, SES/SendGrid/Resend); Python/FastAPI, webhooks and Swagger code generation not defined | Project Plan §5 | Decided stack, roles of Python/FastAPI, WebSocket, webhooks and OpenAPI codegen, ADR list (doc 02 §4, §6, §20) | Medium |
| 17 | Business risk | Engineers and customers exchange phone numbers; partners could take customers off-platform | Not covered | Hidden partner identity, masked calling (phase 2), non-solicitation clause | Medium |
| 18 | Fraud | No checks against fake completions | Not covered | Location check at Reached, time/GPS-stamped photos, OTP, audits | Medium |
| 19 | Field use | Engineer app behaviour without network not designed | Not covered | Offline outbox with ordered sync (doc 02 §14) | Medium |
| 20 | Integrations | Webhook security and duplicate handling not designed | Not covered | Signature check, unique event IDs, queue processing (doc 02 §6.3) | Medium |
| 21 | Files | Malware scanning only "should be added" | Generic SDD | GuardDuty Malware Protection for S3; files unusable until clean | Medium |
| 22 | Non-functional | Performance and availability targets had no numbers | All drafts | Measurable targets (doc 02 §17) | Medium |
| 23 | Plan | 16 – 20 weeks with 3 – 4 developers for 2 web portals, 2 Flutter apps and verification integrations was optimistic | Project Plan §10 | 24 weeks with ~9 people, or 34 – 38 weeks with 4 developers; MVP pilot at week 14 (document 04) | Medium |
| 24 | Decisions | Management decisions were open questions with no proposal, owner or deadline | All drafts | Recommended default (doc 01 §13) + owner and deadline (doc 04 §8) | Medium |
| 25 | App stores | Store requirements (D-U-N-S, account deletion, location justification) not considered | Not covered | Doc 03 §16, risk 16 | Medium |
| 26 | Generic template | Suggested MongoDB or PostgreSQL and React Native or Flutter, conflicting with the CCTV drafts | `PROJECT_HLD_LLD.md` | Resolved by ADR 002 and 003; template marked superseded | Low |
| 27 | KPIs | Dashboard listed metrics without definitions | Management HLD §8 | Scorecard definitions (doc 01 §8.3) | Low |
| 28 | Customer wording | Customer timeline labels differed from system statuses | Project Plan 2.1 | "Customer sees" column in status table (doc 01 §6) | Low |
| 29 | Channels | Admin mobile app was "optional phase 3" in one draft and "not required" in another | Plan §1 vs HLD v2 §2.2 | Not in version 1 | Low |
| 30 | Partner users | A partner company had only one login; no dispatcher role | All drafts | Partner Owner and Partner Manager roles | Low |

---

## 4. What Is New in Version 3.0

**Business (document 01):** executive summary, problem statement, KPIs with targets, scope table (v1 / phase 2 / out of scope), Admin and Partner sub-roles, engineer verification, cancellation and reschedule rules, On Hold and Pending Confirmation statuses, priority-based SLA table, partner scorecard definitions, data-protection section, technology in plain English, delivery summary, 18 decisions with recommended defaults, 10-minute presentation script, glossary.

**Technical (document 02):** container architecture, complete technology stack by language and layer, Python/FastAPI data service scope, Swagger/OpenAPI conventions and code generation, WebSocket rooms and events, inbound and outbound webhooks, BullMQ queues, transactional outbox, five sequence diagrams, ranking formula, corrected SQL, full state machine, SLA engine, data model and classification, API catalogue, security architecture, mobile offline design, observability, NFR targets, 15 critical test scenarios, repository standards, ADRs.

**AWS (document 03):** hosting options compared, target architecture, service mapping, accounts and environments, network and security groups, ECS sizing and scaling, RDS, ElastiCache, S3 design, IAM and WAF rules, CI/CD pipelines, cost estimates (pilot / launch / growth) and savings, alarms, backup and DR, mobile store distribution, scaling roadmap, setup runbook and go-live checklist.

**Plan (document 04):** team and RACI, phase plan with Gantt chart, sprint goals, gates, 18-item risk register, decision owners and deadlines, acceptance criteria, governance, next documents and first 10 working-day actions.

---

## 5. Still Open (needs input)

| Item | Needed from | By |
|---|---|---|
| Approval of the 18 decisions (or acceptance of defaults) | Management | Week 2 |
| Approval of proposed changes P-1 – P-8 (document 01 §13.1) and technical proposals T-1 – T-5 (document 02 §20.1) | Management, tech lead | Week 2 |
| Legal opinion on Partner identity disclosure (P-1), CERT-In point of contact | Legal, project lead | Week 2 |
| Budget approval (document 04 §13) | Management + finance | Week 1 |
| Team members and budget | Management | Week 1 |
| KYB and SMS provider selection and contracts (plus a second SMS provider) | Project lead + finance | Week 4 |
| Pilot city and pilot partners | Management + operations | Week 10 |
| Privacy policy, terms, partner agreement | Legal | Week 10 |
| Exact AWS costs | DevOps (AWS Pricing Calculator with real volumes) | Week 2 |

---

## 6. Review Round 2 — v3.0 → v3.1

**How:** the whole v3.0 pack was read again line by line by three reviewers in parallel (business and compliance; technical design; AWS and delivery plan). About 90 findings were raised. Fixes that correct an error or fill a gap are applied directly. Changes that alter a business rule or the architecture are written as **proposals needing approval** (P-1 – P-8 in document 01 §13.1, T-1 – T-5 in document 02 §20.1) and are not yet applied to the design.

### 6.1 Findings and fixes

| # | Area | Finding in v3.0 | Fix in v3.1 | Severity |
|---|---|---|---|---|
| 31 | Dispatch | Accept statement did not re-check the partner's tier limit or status: a partner holding several offers could exceed its limit, and a suspended partner could still accept | Accept is two conditional updates in one transaction (capacity reservation + ticket win); nightly counter reconciliation (doc 02 §7.2) | High |
| 32 | Dispatch | Wave-expiry job could advance a wave twice on retry, or race with an acceptance | Deterministic job IDs; conditional update on status and wave number (doc 02 §6.4) | High |
| 33 | Matching | PostGIS query could not use the spatial index for radius coverage, and wrongly dropped pincode partners whose office was far away; customer-block and document-expiry rules missing from the query | UNION ALL branches, precomputed coverage area, wave ring for radius only, block and expiry filters (doc 02 §8.3) | High |
| 34 | Lifecycle | Status model had dead ends and missing paths: Unassigned could not be retried or cancelled; no cancel after travel started; no release after engineer assigned; Reopened stuck if partner declined; "not fixed" went back to In Progress after the engineer left; admin reassignment not modelled | Full transition table and diagram rewritten and synced between doc 01 §6 and doc 02 §9; stuck-state sweeper; closure period defined | High |
| 35 | Timers | Fixed 24 h / 48 h reminders for all priorities — meaningless for Critical (on site in 4 h) | Priority-based reminder and escalation table; On Hold pauses the clock; business hours defined (doc 01 §5.7, doc 02 §10; proposal P-6) | High |
| 36 | Reliability | Webhook event could be stored but never processed if the enqueue failed; uniqueness not per provider | Event row + outbox in one transaction, sweeper, unique (provider, event id), raw-body HMAC (doc 02 §6.3) | High |
| 37 | Mobile | Offline actions all carried the same stale version, so every action after the first would fail; photos and notes were discarded on conflict | Expected-status sync; additive data never discarded; idempotency keys 7 days (doc 02 §14, §6.1) | High |
| 38 | Security | Suspension not immediate (access tokens and sockets stayed valid); OTP hash brute-forceable; no SMS-pumping guard | Session epoch check, socket disconnect, HMAC + pepper OTP, daily caps (doc 02 §13.1) | High |
| 39 | Security | Tenant isolation only in application code; raw SQL bypassed it | PostgreSQL row-level security on partner-scoped tables (doc 02 §13.2, ADR 011) | High |
| 40 | Compliance | CERT-In directions not covered: 6-hour incident reporting, 180-day logs in India, NTP; CloudWatch kept logs 30 days only | Log-archive account, ≥ 180-day retention, incident runbook and point of contact (doc 01 §10, doc 03 §5.1, §14.1) | High |
| 41 | Compliance | Consumer Protection (E-Commerce) Rules not considered; hiding Partner identity "always" may conflict with them; no Grievance Officer timelines | Compliance row, complaint process with legal time limits, proposal P-1 with legal opinion (doc 01 §5.8, §10, §13.1) | High |
| 42 | Business | No money flow in v1: no rate card, no quote approval before extra work, unclear who invoices the customer and under whose GSTIN | New §5.10 pricing, quotes and payment at site; decision 12 split into 12a – 12e; proposal P-5 | High |
| 43 | Cost | AWS estimate missed the support plan, public IPv4, flow logs, Textract and DR replication; CloudWatch understated; savings overstated (Graviton counted twice); claimed NAT/ALB/cache could be stopped | Cost tables recomputed: ~US$ 1,045 prod + 340 non-prod ≈ ₹1.22 lakh/month; savings 15 – 20% (doc 03 §13) | Medium |
| 44 | DR | Region-loss RPO 24 h; media photos not replicated; no ECR replication or multi-Region KMS; RTO 8 h optimistic | RDS cross-Region automated backups (RPO ≤ 15 min), media and ECR replication, DR prerequisites, realistic RTO 12 h (doc 03 §15) | Medium |
| 45 | Plan | Team listed as "about 9" but roles add up to ≈ 10 FTE; DevOps 0.5 and designer 0.5 too thin; no security engineer | ≈ 10 FTE, DevOps 1.0 to week 16, designer 1.0 to week 6, external security consultant (doc 04 §3) | Medium |
| 46 | Plan | Phases (3-week) did not match sprints (2-week); Multi-AZ scale-up in week 24 after the launch gate that requires a failover test; Sunday go-live; no holiday buffer | Phases aligned; scale-up week 22; go-live Monday 21 June 2027; 85% capacity + reserve week (doc 04 §2, §4, §5) | Medium |
| 47 | Plan | Pilot would run without reassignment, cancellation or complaints; training and runbooks came after the pilot | Basic Admin tools, training, runbooks and on-call pulled into weeks 11 – 14 (proposal P-4) | Medium |
| 48 | Plan | No budget beyond AWS, no UAT criteria, no cutover/rollback, no post-launch support model | New doc 04 §13 – §16 (≈ ₹1.2 – 1.6 crore indicative) | Medium |
| 49 | Risks | Missing risks: hiring, holidays, single SMS vendor, OCR accuracy, late pen-test findings, region outage, CERT-In, RDS burst, 24 × 7 operations, identity disclosure, pilot recruitment | 11 risks added with triggers and contingencies (doc 04 §7); 6 business risks added (doc 01 §14) | Medium |
| 50 | Business | No warranty, insurance, support channel, priority-abuse rule, DVR password/footage rule, customer-not-available flow, partner-rates-customer | New §5.11, conduct rules §2.4, priority rule §5.4, flows in §5.6 and §5.9 (proposals P-7, P-8) | Medium |
| 51 | KPIs | First-visit fix had no target; SLA KPI did not say which stage; "0 incidents" undefined; scorecard had no thresholds or score formula | KPI table rewritten; performance score formula and action thresholds (doc 01 §1.3, §8.3) | Medium |
| 52 | Technical | Outbox polling latency and duplicate publishing undefined; SLA alerts claimed after sending; timezone of filters undefined; sockets kept room access after reassignment | LISTEN/NOTIFY + jobId de-duplication; claim-before-send; timestamptz and IST day boundaries; socketsLeave (doc 02 §6) | Medium |
| 53 | Technical | Uploads: presigned PUT cannot limit size, MIME trusted from client, EXIF GPS of customer homes kept | Presigned POST, magic-byte check, EXIF strip, orphan cleanup (doc 02 §13.3) | Medium |
| 54 | Data model | Missing tables: customer blocks, complaints, idempotency keys, refresh-token families, notification preferences, language; no partitioning; audit log alterable by DB owner | Tables added; monthly partitioning; audit hash chain + S3 Object Lock (doc 02 §11) | Medium |
| 55 | Testing | No contract tests between Node and Python jobs, failover, soak, migration or restore tests | Added to doc 02 §18; 5 new critical scenarios (16 – 20) | Medium |
| 56 | Versions | MinIO image discontinued; WCAG 2.1 and ASVS unversioned; "Valkey or Redis"; Flutter unpinned; PostgreSQL 17 when 18 is available | LocalStack, WCAG 2.2, ASVS 5.0, Flutter pinned via FVM; Valkey only, PostgreSQL 18 and Node LTS as proposals T-2 – T-4 | Low |
| 57 | Architecture | A separate Python service is heavy for a team with 2 backend developers and v1 load (~0.06 tickets/s) | Proposal T-1 / P-2: defer it to phase 2 | Low |
| 58 | Consistency | Team "8 – 9" (doc 01) vs "~9" (doc 04/README); pilot end not stated in doc 01; growth band 5,000 – 10,000 vs 5,000 – 20,000; "requests/day" ambiguous | All aligned; requests/day defined as service requests | Low |

### 6.2 What management needs to do now

1. Approve or change the 18 decisions **and** proposals P-1 – P-8 by week 2 (document 01 §13, §13.1).
2. Approve the indicative budget (document 04 §13) and confirm the team can start on 4 January 2027.
3. Ask legal for an opinion on Partner identity disclosure (P-1) and name a CERT-In point of contact.
4. Choose the pilot city by week 4 so partner recruitment can start in week 6.

