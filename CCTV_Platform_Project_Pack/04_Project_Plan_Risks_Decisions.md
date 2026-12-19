# CCTV Service Partner Network Platform
## Project Plan, Risks and Decisions · Version 3.1

| | |
|---|---|
| **Document** | 04 of 5 — Project Plan, Team, Risks, Decisions |
| **Version / date** | 3.1 · 17 December 2026 (review round 2 — see document 05 §6) |
| **Audience** | Management, project sponsor, product owner, project lead |
| **Status** | Proposed plan — dates assume project start on Monday 4 January 2027 |
| **Related** | 01 Business HLD · 02 Technical System Design · 03 AWS Deployment · 05 Review Report |

---

## 1. Plan Summary

| Item | Recommended plan |
|---|---|
| Delivery method | Agile, 2-week sprints, demo to business every sprint |
| Team | About **10 full-time equivalents (11 people)** (Section 3) |
| MVP (pilot-ready) | End of **week 14** — Admin web (including basic manual assignment, reassignment, cancel and complaint logging), Partner web, Customer web, Partner & Engineer app (Android) |
| Pilot | One city, 10 – 20 partners, weeks 15 – 18 |
| Version 1 (national launch) | End of **week 24** — all v1 scope, Customer app, iOS, Tamil and Hindi; go-live **Monday 21 June 2027** |
| Hypercare | 4 weeks after launch, then the support model in Section 16 |
| Budget | Indicative **₹1.2 – 1.6 crore** to version 1 including team, AWS and external costs (Section 13 — finance to confirm) |
| Smaller team alternative | 4 developers → MVP about week 20, v1 about week 34 – 38 |

---

## 2. Planning Assumptions

1. Management approves the decisions in document 01, Section 13 by the end of **week 2** (recommended defaults are used if not).
2. Scope is the "In scope for version 1" column in document 01, Section 1.4; payments, AMC and masked calling are phase 2.
3. One KYB verification provider is contracted by **week 4** (one sprint before the integration work starts).
4. AWS accounts, domain, D-U-N-S number and DLT registration are started in **week 1** (external lead times).
5. Operations team nominates pilot partners and Admin users by **week 10**.
6. Planning load: up to ~2,000 service requests/day at national launch (document 02, Section 17).
7. The team is hired or assigned and available from **4 January 2027**. If not (likely, given the holiday period), every date moves by the same delay — see risk 19.
8. Sprints are planned at about **85% capacity** to absorb public holidays (Pongal in week 2, Tamil New Year on 14 April in pilot week 1, Holi) and leave. One extra week of management reserve is held: the latest acceptable go-live is **28 June 2027**.
9. Decision 14 (hosting) is assumed approved with its default (AWS Mumbai) so that AWS set-up can start in week 1.

---

## 3. Team Structure

| Role | Count | Responsibilities |
|---|---|---|
| Project sponsor (management) | — | Approves scope, budget and decisions; steering committee |
| Product owner / business analyst | 1 | Backlog priority, business rules, UAT, partner onboarding process |
| Project lead / tech lead (architect) | 1 | Architecture, code reviews, dispatch and security modules, technical decisions, delivery reporting |
| Backend engineers (NestJS; one also Python FastAPI if proposal T-1 is not approved) | 2 | API modules, integrations, workers, data service |
| Web engineers (Next.js) | 2 | Admin portal, partner and customer portal, dashboards |
| Mobile engineers (Flutter) | 2 | Partner & Engineer app, Customer app |
| QA engineer (manual + automation) | 1 | Test plans, Playwright, Maestro, k6 load tests, UAT support. Developers own unit/integration tests; the product owner and operations team run UAT |
| UI/UX designer | **1 (weeks 1 – 6)**, 0.5 (weeks 7 – 18), then on call | Wireframes, design system, mobile and web screens; Customer app screens designed by week 16 |
| DevOps / cloud engineer | **1 (weeks 1 – 16)**, then 0.5 | Terraform (5 stacks × 3 environments), CI/CD, monitoring, security baseline, production by week 15, on-call rota |
| Security consultant (external, part-time) | ~15 days | Threat model review (week 3), security review of auth/dispatch (week 12), independent pen test (weeks 21 – 22) — not the DevOps engineer |
| **Total** | **≈ 10 FTE, 11 people** | v3.0 said "about 9"; the roles listed always added up to about 10 |

The tech lead carries architecture, reviews and delivery reporting; if the product owner cannot also act as delivery manager (ceremonies, status reports, vendor follow-up), add a part-time project coordinator.

### 3.1 Responsibility matrix (RACI)

R = Responsible · A = Accountable · C = Consulted · I = Informed

| Activity | Sponsor | Product owner | Tech lead | Developers | QA | DevOps | Operations team |
|---|---|---|---|---|---|---|---|
| Business decisions and scope | A | R | C | I | I | I | C |
| Architecture and technical design | I | C | A/R | C | C | C | I |
| Development | I | C | A | R | C | C | I |
| Testing and quality | I | C | A | C | R | C | C |
| AWS setup and deployments | I | I | A | C | I | R | I |
| Security review and pen test | I | I | A | C | C | C (external consultant R) | I |
| UAT sign-off | A | R | C | I | C | I | R |
| Partner recruitment and onboarding | A | C | I | I | I | I | R |
| Go-live decision | A | R | C | I | C | C | C |

---

## 4. Phase Plan

| Phase | Weeks | Main deliverables | Exit criteria |
|---|---|---|---|
| 0. Discovery and design | 1 – 2 | Signed-off decisions, wireframes for key journeys, design system, final LLD (schema, OpenAPI skeleton), AWS accounts, external registrations started | Sponsor sign-off on scope and decisions |
| 1. Foundation | 3 – 4 | Monorepo, CI/CD, Terraform dev environment, auth (OTP, password, 2FA), RBAC, audit, master data, pincode import, web and app shells | Users of all roles can log in on dev |
| 2. Partner onboarding | 5 – 8 | 4-step registration, document upload with malware scan, KYB checks and webhooks, financial extraction, Admin review and approval, tiers, coverage (pincode + radius), engineers with ID verification | A partner can apply and be approved end to end |
| 3. Customer and requests | 9 – 10 | Customer sign-up, sites, devices, request creation, timeline, notifications (push, SMS, email), WebSocket live updates, rate card display | A customer can raise and track a request |
| 4. Dispatch and field service | 11 – 14 | Matching and waves, atomic accept, engineer assignment, Engineer app field flow (offline), arrival check, photos, quote approval, OTP completion, SLA reminders and escalation; **basic Admin tools pulled forward (proposal P-4): unassigned queue, manual assignment, reassignment, cancel, complaint logging**; pilot training (week 14); runbooks and on-call rota ready | **MVP:** full journey works on staging |
| Pilot | 15 – 18 | Production (lean setup) in one city with pilot partners. About 20% of team capacity is reserved for pilot support and fixes | Pilot KPIs reviewed; go/no-go for national launch (decision 18) |
| 5. Admin operations and reports | 15 – 18 | Request control centre, dashboards, coverage gaps, scorecards, exports | Operations team can run the network |
| 6. Customer app, iOS and languages | 19 – 20 | Customer Flutter app (build started week 17), iOS builds, Tamil and Hindi, reschedule, reopen | Store builds in testing |
| 7. Hardening and UAT | 21 – 23 | Production scale-up to Multi-AZ and forced failover test (week 22), load tests, security tests, external pen test and retest, DR restore test, performance tuning, 2 UAT rounds | No critical/high defects; UAT signed |
| 8. Launch | 24 | Store release, cutover (Section 15), final training refresh, go-live Monday 21 June 2027 | **Version 1 live** |
| Hypercare | 25 – 28 | Daily monitoring, fast fixes, handover to the support model (Section 16) | Stable operation |

Phases now line up with the 2-week sprints in Section 5 (v3.0 had 3-week phases that did not match the sprints).

```mermaid
gantt
  title Delivery plan - recommended team - assumed start 4 Jan 2027
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Foundation
  Discovery and design            :p0, 2027-01-04, 14d
  Foundation                      :p1, after p0, 14d
  section MVP build
  Partner onboarding              :p2, after p1, 28d
  Customer and requests           :p3, after p2, 14d
  Dispatch and field service      :p4, after p3, 28d
  MVP ready                       :milestone, m1, after p4, 0d
  section Pilot and version 1
  Pilot in one city               :p5a, after p4, 28d
  Admin operations and reports    :p5, after p4, 28d
  Customer app, iOS, languages    :p6, after p5, 14d
  Hardening and UAT               :p7, after p6, 21d
  Launch                          :p8, after p7, 7d
  Version 1 live                  :milestone, m2, after p8, 0d
  Hypercare                       :p9, after p8, 28d
```

Key dates (if started 4 January 2027): MVP ready **end of week 14 (11 April 2027)** · pilot **12 April – 9 May 2027** · version 1 live **Monday 21 June 2027** (v3.0 said Sunday 20 June; a go-live should be on a working day with the full team present) · management reserve: latest go-live 28 June 2027.

---

## 5. Sprint Plan (2-week sprints)

| Sprint | Weeks | Sprint goal |
|---|---|---|
| S0 | 1 – 2 | Decisions and proposals signed; wireframes; design system; LLD; AWS Control Tower and accounts; D-U-N-S, DLT and KYB vendor processes started; versions confirmed (T-3, T-4) |
| S1 | 3 – 4 | Monorepo + CI/CD; dev environment on AWS; login for all roles; RBAC + row-level security; audit; master data; pincode ETL; threat model review |
| S2 | 5 – 6 | Partner registration (4 steps); document uploads; KYB integration and webhooks (KYB contract signed by week 4 so the sandbox is ready) |
| S3 | 7 – 8 | Admin verification and approval; financial review with document extraction; tiers; coverage; engineers |
| S4 | 9 – 10 | Customer sites and devices; request creation; timeline; notifications; WebSocket; rate card |
| S5 | 11 – 12 | Dispatch engine (eligibility, ranking, waves, atomic accept); partner offers on web and app; engineer assignment; manual assignment, reassignment and cancel for Admin; security review |
| S6 | 13 – 14 | Engineer field flow (offline, photos, location check, quote, OTP); SLA timers and escalation; complaint logging; production (lean) environment; runbooks and on-call; pilot training — **MVP** |
| S7 | 15 – 16 | Pilot go-live; Admin control centre; dashboards; pilot fixes |
| S8 | 17 – 18 | Reports and exports; coverage gaps; scorecards; pilot fixes; Customer app build starts |
| S9 | 19 – 20 | Customer app complete; iOS; Tamil and Hindi; reschedule, reopen; UAT test cases ready |
| S10 | 21 – 22 | Production scale-up to Multi-AZ + forced failover test; load, security and DR tests; pen test; performance tuning; UAT round 1 |
| S11 | 23 – 24 | Pen-test retest; UAT round 2; store release; training refresh; cutover; **launch** |

### 5.1 Smaller team alternative

| Team | MVP | Version 1 | Trade-off |
|---|---|---|---|
| Recommended (≈ 10 FTE) | Week 14 | Week 24 | Balanced speed and quality |
| Lean (tech lead + 1 backend + 1 web + 1 Flutter + part-time QA) | ~Week 20 | ~Week 34 – 38 | Lower monthly cost, longer time to market, higher key-person risk |

---

## 6. Milestones and Sign-offs

| Gate | When | Who signs | What is checked |
|---|---|---|---|
| G1 — Scope and design approved | End of week 2 | Sponsor, product owner | Decisions, wireframes, this design pack |
| G2 — Foundation ready | End of week 4 | Tech lead | Environments, CI/CD, security baseline |
| G3 — MVP ready | End of week 14 | Product owner | End-to-end journey on staging; MVP exit criteria (Section 9) |
| G4 — Pilot go/no-go | End of week 18 | Sponsor, operations | Thresholds in decision 18 (document 01 §13): median acceptance < 30 min, on-site SLA ≥ 85%, rating ≥ 4.0, no open critical defect, no data incident, ≥ 70% pilot partners active weekly |
| G5 — Launch readiness | End of week 23 | Sponsor, product owner, tech lead | UAT exit criteria (Section 14), pen test retest, Multi-AZ failover and DR test done in week 22, go-live checklist (document 03) |
| G6 — Hypercare exit | End of week 28 | Sponsor | Stable KPIs, support handover |

---

## 7. Risk Register

Likelihood (L) and impact (I): H = high, M = medium, L = low.

| # | Risk | L | I | Mitigation | Owner |
|---|---|---|---|---|---|
| 1 | Business decisions are delayed and block design | M | H | Recommended defaults in document 01; decision deadline week 2; later changes go through change control | Sponsor |
| 2 | Not enough partners in the pilot city | M | H | Recruit 10 – 20 pilot partners before week 12; coverage-gap report guides recruitment | Operations |
| 3 | Partners or engineers find the app hard to use | M | H | Simple screens, Tamil and Hindi, training videos, WhatsApp support line, pilot feedback loop | Product owner |
| 4 | Poor network at sites (basements, rural) | H | M | Offline outbox in Engineer app; field testing in pilot | Mobile lead |
| 5 | Two partners win the same request | L | H | Atomic database accept; load test with 50 simultaneous accepts | Tech lead |
| 6 | External lead times (DLT, SES production access, D-U-N-S, store review, KYB contract) | H | M | Start all in week 1 with named owners; push and email fallback | Project lead |
| 7 | KYB or credit provider is unavailable | M | M | "Manual review" state; never auto-reject or auto-approve on provider failure | Backend lead |
| 8 | Sensitive data leak | L | H | Role-based DTOs, encryption, audit, pen test, breach runbook | Tech lead |
| 9 | DPDP compliance gaps at launch | M | H | Legal review by week 6; consent, rights and grievance features in MVP | Sponsor + legal |
| 10 | Scope creep (payments, AMC, chat) | H | M | Phase 2 backlog; change requests assessed for time and cost | Product owner |
| 11 | Key-person dependency in a small team | M | H | ADRs, runbooks, code reviews by two people, documented environments | Tech lead |
| 12 | AWS cost higher than planned | M | M | Budgets and anomaly alerts; lean pilot setup; savings plans after 3 months | DevOps |
| 13 | Partners take customers off-platform | M | H | Hidden partner identity, masked calling (phase 2), non-solicitation clause, steady request flow as incentive | Sponsor |
| 14 | Fake or poor-quality completions | M | M | Location check, time/GPS-stamped photos, OTP, random quality audits, reopen rate in scorecard | Operations |
| 15 | Customers do not receive OTP SMS | M | M | In-app confirmation, WhatsApp fallback, resend limits, delivery monitoring via webhooks | Backend lead |
| 16 | App store rejection | M | M | Foreground-only location, account deletion feature, privacy disclosures prepared early | Mobile lead |
| 17 | Geo queries slow at scale | L | M | GiST indexes, query plans reviewed, load tests, read replica | Backend lead |
| 18 | Business and development understand a rule differently | M | M | Clickable prototype in week 2; sprint demos; acceptance criteria on every story | Product owner |

**Additional risks found in review round 2 (v3.1)** — with an early-warning trigger and a contingency plan:

| # | Risk | L | I | Trigger (early warning) | Mitigation / contingency | Owner |
|---|---|---|---|---|---|---|
| 19 | Team not hired or not available by 4 January (holiday period) | H | H | Fewer than 8 FTE confirmed by 28 Dec | Start with S0 design work by available people; shift all dates by the delay; use contractors for web/mobile | Sponsor |
| 20 | Holidays and leave reduce sprint capacity | H | L | Velocity < 85% of plan for 2 sprints | 85% capacity planning; management reserve week | Tech lead |
| 21 | Single SMS provider outage (OTP cannot be sent) | M | H | OTP delivery rate < 95% for 15 min | Second SMS provider contracted and DLT templates registered on both; WhatsApp OTP fallback; in-app confirmation | Backend lead |
| 22 | Textract reads Indian financial documents poorly | M | M | Extraction confidence < 70% on pilot documents | Verification Officer enters figures manually (always possible); evaluate other OCR in phase 2 | Product owner |
| 23 | Pen test finds critical issues late (week 22) | M | H | Critical/high findings in the week 12 security review | Security review in week 12; retest slot booked in week 23; launch moves into the reserve week if needed | Tech lead |
| 24 | Mumbai region or major AWS outage | L | H | AWS Health event | DR runbook (document 03 §15), RPO ≤ 15 min, yearly game-day | DevOps |
| 25 | Cyber incident not reported to CERT-In within 6 hours | L | H | Any S1/S2 incident | Incident runbook (document 03 §14.1), named point of contact, table-top before go-live | Tech lead |
| 26 | RDS burstable instance throttles under load | M | M | `CPUSurplusCreditsCharged` > 0 | Move to `db.m7g.large` (budgeted option) | DevOps |
| 27 | No 24 × 7 operations cover for Critical requests | M | H | Critical requests at night not acted on in 1 h during pilot | On-call rota for operations desk; or Critical only in business hours until staffed | Operations |
| 28 | Legal conflict over hidden Partner identity | M | H | Legal opinion in week 2 says disclosure is required | Proposal P-1 (Partner details on invoice and on request) | Sponsor + legal |
| 29 | Pilot partners not recruited and verified in time | M | H | Fewer than 10 partners applied by week 9 | Start recruitment in week 6 (not week 10); Verification Officer onboarding desk | Operations |

---

## 8. Decision Register

Recommended defaults are in document 01, Section 13. This table adds the **owner** and the **latest week the decision is needed** without delaying the plan.

| No. | Decision | Owner | Needed by |
|---|---|---|---|
| 1 | Customer types | Sponsor | Week 2 |
| 2 | Services included | Sponsor | Week 2 |
| 3 | Coverage method | Sponsor | Week 2 |
| 4 | Dispatch rule (first acceptance wins) | Sponsor | Week 2 |
| 5 | Distance groups and response windows | Operations | Week 10 (configurable) |
| 6 | Mandatory partner documents | Sponsor + finance | Week 4 |
| 7 | What tiers control | Sponsor + finance | Week 6 |
| 8 | When timers start | Operations | Week 10 |
| 9 | Business-hours calendar for SLA | Operations | Week 10 |
| 10 | Partner identity hidden after completion | Sponsor | Week 2 |
| 11 | OTP at arrival, completion or both | Sponsor | Week 8 |
| 12a – 12e | Commercial model: platform fee, payments, invoicing, payouts, deposits | Sponsor + finance | 12b – 12e: week 2 (affect scope); 12a fee model: week 10 |
| 13 | Languages | Sponsor | Week 8 |
| 14 | Hosting provider and region | Sponsor | Week 1 |
| 15 | Auto-close if customer does not confirm | Operations | Week 10 |
| 16 | Engineer verification level | Sponsor | Week 6 |
| 17 | Cancellation and reschedule rules | Operations | Week 8 |
| 18 | Pilot city and pilot partners | Sponsor + operations | Pilot city: week 4; partner list: week 9 (recruitment starts week 6) |
| P-1 – P-8 | Proposed changes from review round 2 (document 01 §13.1) | Sponsor; P-1 with legal; P-2, P-3 with tech lead | Week 2 |

---

## 9. Acceptance Criteria

### 9.1 MVP exit (week 14)

- A partner can register, be verified, be approved, set coverage and add a verified engineer.
- A customer can register, add a site and device, and raise a request.
- The request is offered in waves; exactly one partner wins; unassigned requests reach Admin.
- The engineer completes the job with photos and customer OTP, also after working offline.
- Priority-based reminders and escalations work (Critical 1 h / 2 h through Low 48 h / 72 h).
- Admin can assign manually, reassign, cancel and log complaints.
- Pilot users (Admin team, partners, engineers) trained; runbooks and on-call rota in place.
- Role-based access, audit logging and privacy rules pass the critical test scenarios (document 02, Section 18).
- Monitoring, alarms and backups are active on the pilot production environment.

### 9.2 Version 1 launch (week 24)

- All version 1 scope delivered and accepted by the product owner.
- Non-functional targets met in load tests (document 02, Section 17).
- External penetration test: no critical or high findings open.
- Restore test and Multi-AZ failover test passed.
- Store apps approved; legal texts published; operations team trained.
- Go-live checklist completed (document 03, Section 18.1).

### 9.3 Definition of done (every user story)

Code reviewed · unit and integration tests pass · OpenAPI updated · translation keys added · accessibility checked · deployed to staging · product owner accepted · documentation updated.

---

## 10. Governance and Communication

| Meeting / report | Frequency | Audience | Content |
|---|---|---|---|
| Stand-up | Daily, 15 minutes | Delivery team | Progress, blockers |
| Sprint demo | Every 2 weeks | Product owner, operations, sponsor (optional) | Working software |
| Status report | Weekly | Sponsor, management | Red/amber/green status, progress vs plan, risks, decisions pending |
| Steering committee | Monthly | Sponsor, management, project lead | Scope, budget, milestones, escalations |
| Change control | As needed | Product owner, project lead, sponsor | Impact of scope changes on time and cost |

---

## 11. Documents Still to Produce

| Document | Owner | When |
|---|---|---|
| Wireframes and clickable prototype | UI/UX designer | Weeks 1 – 2 |
| Detailed LLD: full database DDL / Prisma schema, OpenAPI specification | Tech lead | Week 2, then maintained in code |
| Test plan and test cases | QA | Week 4 |
| Partner agreement, standard operating procedures, service rate card | Operations + legal | Week 8 |
| Privacy policy, terms of use, consent texts, grievance process | Legal | Week 10 |
| Runbooks (deploy, restore, incident, breach, CERT-In reporting) | DevOps + tech lead | **Week 13** (needed for the pilot production environment) |
| Training material for Admin team, partners and engineers | Product owner | **Week 13** for the pilot; updated by week 23 |
| UAT test cases and tester list | Product owner + QA | Week 20 |
| Cutover and rollback plan | Tech lead + DevOps | Week 22 |

---

## 12. Immediate Next Steps (first 10 working days)

1. Share this design pack with management and hold a 60-minute review; sign off decisions 1 – 4, 10, 12 and 14 and the proposed changes P-1 – P-8.
2. Confirm team members, budget (Section 13) and project start date; ask legal for an opinion on Partner identity disclosure (P-1) and name the CERT-In point of contact.
3. Start D-U-N-S, Apple Developer and Google Play organisation account registration.
4. Start DLT registration (entity, sender IDs, templates) through the SMS provider.
5. Shortlist two KYB providers, compare quotes and test their sandboxes.
6. Create the AWS Organization and accounts; set budgets and alerts.
7. Designer starts wireframes for the four key journeys: partner registration, request creation, partner accept and assign, engineer completion.
8. Tech lead sets up the monorepo skeleton and CI pipeline.
9. Operations prepares the pilot city choice and partner recruitment list.
10. Legal begins the privacy policy, terms and partner agreement (including non-solicitation, data-processing, conduct, insurance and warranty clauses).

---

## 13. Indicative Budget to Version 1 (new in v3.1)

v3.0 gave only the AWS cost. The team is by far the largest cost. Figures are **planning estimates for finance to confirm** with actual salaries and quotes.

| Item | Basis | Indicative amount |
|---|---|---|
| Delivery team | ≈ 10 FTE × 28 weeks (to end of hypercare) × blended ₹1.5 – 2.0 lakh per FTE-month (cost to company) | ₹1.0 – 1.3 crore |
| External security consultant + pen test and retest | ~15 days + test | ₹3 – 6 lakh |
| AWS | Non-prod from week 1 (~₹30,000/month), lean production from week 13, full production from week 22 (document 03 §13) | ₹5 – 7 lakh |
| Legal (privacy policy, terms, partner agreement, P-1 opinion) | Quote | ₹2 – 4 lakh |
| KYB, SMS, WhatsApp, Maps during build and pilot | Usage | ₹1 – 2 lakh |
| Store accounts, domain, tools (mobile CI, design tool, monitoring) | — | ₹1 – 2 lakh |
| Contingency | ~10% | ₹12 – 15 lakh |
| **Total to version 1 + hypercare** | | **≈ ₹1.2 – 1.6 crore** |

**After launch (monthly run cost):** AWS ~₹1.2 lakh at launch + messaging and verification by volume + the run team in Section 16.

---

## 14. User Acceptance Testing (new in v3.1)

| Item | Rule |
|---|---|
| Testers | Product owner, 2 Operations staff (Admin roles), 1 Verification Officer, 1 Support Agent, 3 – 5 pilot partners with their engineers, 5 – 10 friendly customers |
| Entry criteria | Feature complete for the round; all P1/P2 defects from system testing fixed; test cases signed by product owner; staging loaded with realistic anonymised data |
| Round 1 (weeks 21 – 22) | All end-to-end journeys, all roles, all statuses, Tamil and Hindi |
| Round 2 (week 23) | Retest of fixes, regression, performance on production-like staging |
| Exit criteria | 100% of critical journeys passed; no open critical/high defect; medium defects have an agreed fix date; sign-off by product owner and operations (RACI) |

---

## 15. Cutover, Rollback and No-Go Criteria (new in v3.1)

| Step | When | Detail |
|---|---|---|
| Code freeze | Wednesday 16 June 2027 | Only launch-blocking fixes after this |
| Data | 16 – 18 June | Migrate pilot data (partners, engineers, customers, open requests) from the pilot environment, or keep the pilot production environment and scale it up (preferred — same environment since week 22) |
| Go / no-go meeting | Friday 18 June | Sponsor decides using the criteria below |
| Go-live | Monday 21 June, 10:00 IST | Stores released, DNS live, partners informed by SMS/WhatsApp |
| Rollback | Within 4 hours if a no-go condition appears | Blue/green switch-back to previous release; mobile apps stay on previous minimum version; communication templates prepared |

**No-go if any of these is true:** an open critical defect or pen-test finding; failed restore or failover test; DLT SMS templates or store approvals missing; legal texts not published; operations desk or on-call rota not staffed for week 1.

---

## 16. Support Model After Hypercare (new in v3.1)

| Level | Who | Hours | Handles | Response target |
|---|---|---|---|---|
| L1 | Admin Support Agents (operations team) | Mon – Sat 8 am – 8 pm; on-call phone 24 × 7 for Critical requests and outages | Customer and partner calls, how-to questions, request issues, complaint logging | Answer in 4 business hours; Critical in 30 min |
| L2 | Rotating developer + QA ("support of the week") | Business hours; on-call for production incidents | Data fixes, bugs, configuration, integration failures | P1 in 1 hour, P2 in 1 business day |
| L3 | Development team | Business hours | Code changes, root-cause fixes, releases | Per sprint, hotfix for P1 |

**Run team after launch (indicative):** tech lead, 2 backend/web developers, 1 Flutter developer, 1 QA, 0.5 DevOps (≈ 5.5 FTE), plus any phase 2 build team. The operations team (Admin roles) is a business cost and should be sized by request volume — roughly one Support Agent per 300 – 400 requests per day at launch.
