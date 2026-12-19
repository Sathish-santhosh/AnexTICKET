# AnexTicket (AnexGATE / AnexSECURE) — Project Design Pack v3.1 + v4.0 Override

> **IMPORTANT — v4.0 AnexGATE / AnexSECURE Pivot (19 December 2026):**
> Read [`../docs/ANEXTICKET_V4_FLOW_SPEC.md`](../docs/ANEXTICKET_V4_FLOW_SPEC.md) **first**.
> - **Multi-Product Scope:** Not CCTV only — covers **CCTV, Routers, Firewalls, and OT Shield** across all of India.
> - **Admin-First Allocation Flow:** Customer tickets land at **AnexSECURE Admin first** (`CREATED → ADMIN_TRIAGE`); Admin searches nearby verified Partners (PostGIS + product capability + capacity) and **allocates** to the selected Partner (`ALLOCATED`), who assigns a verified Engineer (`ENGINEER_ASSIGNED`).
> - **Strict Customer White-Label:** Customers must **never** know third-party Partner/Vendor companies exist — all customer-facing copy, UI, and DTOs show **AnexGATE / AnexSECURE** only.

**Date:** 17 December 2026 (v4.0 override: 19 December 2026) · **Status:** Updated baseline for AnexTicket

This folder holds the complete project details and system design for the CCTV Service Partner Network Platform. It replaces all earlier drafts (listed in document 05).

## What is in this folder

| File | What it is | Who should read it |
|---|---|---|
| `CCTV_Platform_Project_Pack.html` | All six documents in one web page with diagrams (open in any browser; needs internet for the diagrams) | Everyone — easiest way to read |
| `CCTV_Platform_Project_Pack.pdf` | Same content as a PDF, ready to print or email (all six documents) | Engineering, offline reading |
| `01_Management_Business_HLD.pdf` | Business HLD only, with the cover page — the short handout for management | Management |
| `01_Management_Business_HLD.md` | Business design: roles, journeys, workflows, statuses, privacy, dashboards, rules, decisions, presentation script | Management, operations |
| `02_Technical_System_Design.md` | Architecture, tech stack (Next.js, NestJS, Flutter, Python/FastAPI, PostgreSQL/PostGIS, Redis, WebSocket, webhooks, Swagger), data model, APIs, security, testing | Engineering team, reviewers |
| `03_AWS_Deployment_Architecture.md` | AWS hosting design, network, security, CI/CD, scaling, backup/DR, cost estimates, go-live checklist | DevOps, management (cost sections) |
| `04_Project_Plan_Risks_Decisions.md` | Team, timeline, sprints, milestones, risks, decision owners, acceptance criteria, next steps | Management, project lead |
| `05_Document_Review_Report.pdf` | Review report as a PDF, ready to send to a manager | Management, project lead |
| `05_Document_Review_Report.md` | What was wrong or missing in earlier drafts and how v3.0 and v3.1 fix it | Project lead, reviewers |
| `06_Phase_Wise_Implementation_Plan.md` / `.pdf` | 28-week phase-by-phase checklist: week-by-week steps, what must be complete, gates, weekly tracking sheet | Project lead, delivery team, management |

## Suggested reading order

- **Management (20 minutes):** HTML/PDF → Document 01 sections 0, 12, 13 (including 13.1 proposed changes) → Document 03 section 13 (cost) → Document 04 sections 1, 7 and 13 (budget).
- **Engineering team:** Documents 02 → 03 → 04.
- **Project lead (running the project):** Document 06, every week.
- **Presenting to management:** Document 01, section 15 (10-minute script).

## Key facts

| | |
|---|---|
| Users | Admin, Partner, Engineer, Customer |
| Applications | Admin Web, Partner Web, Customer Web (Next.js) · Customer App, Partner & Engineer App (Flutter) |
| Backend | NestJS (TypeScript) modular monolith + Python FastAPI data service |
| Data | PostgreSQL 17 + PostGIS, Redis/Valkey (BullMQ), Amazon S3 |
| Real time and integrations | WebSocket (Socket.IO), webhooks, OpenAPI/Swagger |
| Hosting | AWS Mumbai (ap-south-1), backups in Hyderabad (ap-south-2) |
| Timeline | MVP pilot week 14 · Version 1 week 24, go-live Monday 21 June 2027 (recommended team ≈ 10 FTE) |
| AWS cost (indicative) | ~US$ 1,385/month (≈ ₹1.22 lakh) production + test at launch, incl. AWS Business Support; lean pilot ~₹49,000 |
| Project budget (indicative) | ≈ ₹1.2 – 1.6 crore to version 1 incl. team (document 04 §13, finance to confirm) |
| Waiting for management | 18 decisions + 8 proposed changes P-1 – P-8 (document 01 §13, §13.1), by week 2 |
