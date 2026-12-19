# CCTV Service Partner Network Platform
## AWS Deployment Architecture · Version 3.1

| | |
|---|---|
| **Document** | 03 of 5 — AWS Deployment Architecture, DevOps and Cost |
| **Version / date** | 3.1 · 17 December 2026 (review round 2 — see document 05 §6) |
| **Audience** | Management (Sections 1, 2, 13), DevOps, engineering leads, security reviewers |
| **Status** | Recommended design, pending hosting decision 14 in document 01 (week 1 AWS set-up assumes the default is approved) |
| **Related** | 01 Business HLD · 02 Technical System Design · 04 Project Plan · 05 Review Report |

---

## 1. Recommendation in One Page

**Host the platform on AWS in the Mumbai region (ap-south-1), on Amazon ECS with AWS Fargate, Amazon RDS for PostgreSQL (with PostGIS) in Multi-AZ, Amazon ElastiCache, Amazon S3 and CloudFront with AWS WAF. Copy backups to the Hyderabad region (ap-south-2). Manage everything with Terraform and deploy with GitHub Actions.**

| Question | Answer |
|---|---|
| Why AWS? | Mature managed services for every part of our stack, two Indian regions, strong security tooling, pay-as-you-grow |
| Why Mumbai? | Lowest latency for Indian users, three Availability Zones, all required services available; databases, files and backups stay in India (a few global services — CloudFront edge caching, Firebase push, Google Maps — process limited data elsewhere and are disclosed in the privacy notice) |
| Why ECS Fargate? | No servers to patch, supports WebSockets and background workers, auto-scales, simple for a small team |
| How reliable? | Every tier runs in two Availability Zones; a data-centre failure does not stop the service; target 99.9% availability |
| How secure? | Private network for app and data, WAF at the edge, encryption everywhere, least-privilege access, full audit trail, security logs kept 180 days in India (CERT-In) |
| What does it cost? | About **US$ 1,045/month** production + **US$ 340/month** test environments at launch (≈ **₹1.2 lakh/month**, including AWS Business Support); a lean pilot setup is about **US$ 560/month** in total (≈ ₹49,000); about 15 – 20% of production can be saved with 1-year commitments after usage is stable |
| How do we deploy? | Every code change is tested automatically; production releases need approval and can be rolled back in minutes |

**Current practice vs this platform:** our existing internal tools run with Docker Compose on a single server and are deployed with Ansible. That suits internal tools, but a customer-facing, India-wide service needs high availability, automatic scaling, managed backups and stronger security. That is why this design moves to managed AWS services.

---

## 2. Hosting Options Compared

| Option | Verdict | Reason |
|---|---|---|
| Single EC2 / Lightsail server with Docker Compose | Not for production | Single point of failure, manual patching and scaling; acceptable only for demos |
| AWS App Runner | Rejected | No WebSocket support; limited control over networking and workers |
| AWS Lambda + API Gateway (serverless) | Rejected for the core | Long-lived sockets, BullMQ workers and PostgreSQL connection pooling fit poorly; Lambda kept for small glue tasks only |
| AWS Amplify Hosting for Next.js + ECS for API | Possible | Works, but splits tooling and pipelines; keep everything on ECS for one deployment model |
| Amazon EKS (Kubernetes) | Not now | Extra control-plane cost and Kubernetes skills needed; revisit only at large scale |
| **Amazon ECS on AWS Fargate** | **Chosen** | Serverless containers, per-service IAM roles, native ALB + WebSocket support, auto-scaling, blue/green deploys |
| Amazon ECS on EC2 | Later option | Cheaper at very high steady load, but more operations work |

---

## 3. Target Architecture

```mermaid
flowchart TB
  USERS["Users - web browsers and Flutter apps"] --> R53["Route 53 DNS"]
  R53 --> CF["Amazon CloudFront<br/>+ AWS WAF + Shield Standard"]

  subgraph REGION["AWS ap-south-1 Mumbai"]
    subgraph VPC["VPC 10.20.0.0/16 - two Availability Zones"]
      subgraph PUB["Public subnets"]
        ALB["Application Load Balancer<br/>HTTPS 443"]
        NAT["NAT Gateways"]
      end
      subgraph APP["Private app subnets - ECS Fargate"]
        PW["portal-web<br/>Next.js"]
        AW["admin-web<br/>Next.js"]
        API["api<br/>NestJS REST + WebSocket"]
        WRK["worker<br/>NestJS BullMQ"]
        PY["data-service<br/>Python FastAPI"]
      end
      subgraph DATA["Private data subnets"]
        RDS[("RDS PostgreSQL 17 + PostGIS<br/>Multi-AZ")]
        REDIS[("ElastiCache Valkey/Redis<br/>primary + replica")]
      end
    end
    S3[("S3 buckets<br/>documents, media, exports")]
    SES["Amazon SES"]
    TX["Amazon Textract"]
    SM["Secrets Manager + KMS"]
    CW["CloudWatch, X-Ray,<br/>GuardDuty, CloudTrail"]
    ECR["Amazon ECR"]
  end

  subgraph DR["AWS ap-south-2 Hyderabad"]
    BK[("Backup copies<br/>RDS snapshots, S3 replicas")]
  end

  CF --> ALB
  ALB --> PW
  ALB --> AW
  ALB --> API
  API --> RDS
  API --> REDIS
  WRK --> RDS
  WRK --> REDIS
  PY --> RDS
  PY --> REDIS
  API --> PY
  API --> S3
  PY --> S3
  PY --> TX
  WRK --> SES
  WRK --> NAT
  NAT --> EXT["MSG91, FCM, Google Maps,<br/>KYB provider"]
  RDS -. "snapshot copy" .-> BK
  S3 -. "replication" .-> BK
  GH["GitHub Actions"] --> ECR
  GH --> APP
```

---

## 4. Service-by-Service Mapping

| Platform component | AWS service | Production configuration (launch) | Why |
|---|---|---|---|
| DNS | Route 53 | Public hosted zone; health checks | Managed DNS, alias records to CloudFront |
| TLS certificates | AWS Certificate Manager | One cert in **us-east-1** for CloudFront, one in ap-south-1 for ALB | Free, auto-renewing |
| CDN and edge | CloudFront | 3 distributions: portal, admin, api (WebSocket enabled, caching off for api) | TLS at edge, static caching, hides ALB |
| Web firewall | AWS WAF | Web ACLs for portal/api and admin (created in us-east-1 for CloudFront) | OWASP rules, rate limiting, bot filtering |
| DDoS | AWS Shield Standard | Automatic | Free layer 3/4 protection |
| Load balancer | Application Load Balancer | Host-based routing, idle timeout 120 s, accepts traffic only from CloudFront | WebSocket support, health checks |
| Containers | ECS on Fargate (ARM64 / Graviton) | 5 services (Section 7) | No servers, ~20% cheaper on ARM |
| Container registry | Amazon ECR | Enhanced scanning with **Amazon Inspector**, immutable tags; lifecycle keeps last 30 untagged/SHA images but **never expires `v*` release tags** (so rollback to any release always works); replicated to ap-south-2 for DR | Secure image store |
| Database | RDS for PostgreSQL 17 | db.t4g.large Multi-AZ, gp3 100 GB autoscaling to 500 GB, PostGIS, 14-day PITR | Managed HA database with geo support |
| Cache and queues | ElastiCache for Valkey 8 (proposal T-2) | cache.t4g.small primary + replica, Multi-AZ failover, TLS, `noeviction` | BullMQ queues, Socket.IO adapter |
| Object storage | Amazon S3 | 5 buckets (Section 10) with KMS encryption | Documents and media |
| Malware scanning | GuardDuty Malware Protection for S3 | On upload to documents and media buckets | Blocks infected files |
| Email | Amazon SES | Verified domain, DKIM/SPF/DMARC, production access | Transactional email |
| Document OCR | Amazon Textract | Called by data-service | Financial figure extraction |
| Secrets | Secrets Manager | Per environment; DB password auto-rotation | No secrets in code |
| Configuration | SSM Parameter Store | Non-secret settings per environment | Simple config |
| Encryption keys | AWS KMS | Separate keys for data, documents, media, logs | Key separation and audit |
| Logs, metrics, alarms | CloudWatch (+ Container Insights, Synthetics) | 30 days searchable in CloudWatch, then exported to the log-archive S3 bucket and kept **≥ 180 days in India** (CERT-In); dashboards, alarms | Operations visibility and compliance |
| Network logs | VPC Flow Logs | All VPCs → log-archive S3, 180 days | Incident investigation (CERT-In) |
| Tracing | AWS X-Ray via AWS Distro for OpenTelemetry | Sidecar collector | End-to-end traces |
| Threat detection | GuardDuty, Security Hub, AWS Config, CloudTrail (org trail) | Enabled in all accounts | Security monitoring and compliance |
| Backups | AWS Backup + RDS cross-Region automated backups | Daily RDS snapshots copied to ap-south-2, plus continuous backup replication to ap-south-2 for point-in-time restore there (RPO minutes) | Disaster recovery |
| Chat alerts | Amazon Q Developer in chat applications (formerly AWS Chatbot) | Alarms to Microsoft Teams or Slack | Fast response |
| Cost control | AWS Budgets, Cost Explorer, Cost Anomaly Detection | Monthly budget alerts at 80% and 100% | No surprise bills |

---

## 5. AWS Accounts and Environments

### 5.1 Account structure (AWS Organizations)

| Account | Purpose | Notes |
|---|---|---|
| Management | Billing, AWS Organizations, IAM Identity Center, service control policies | No workloads |
| `cctv-nonprod` | Development and staging environments | Fargate scaled to zero and RDS stopped outside office hours (NAT, ALB and cache keep running) |
| `cctv-prod` | Production only | Restricted access, approval-gated deployments |
| `cctv-log-archive` | Central, write-once copy of CloudTrail, Config, VPC Flow, ALB/CloudFront/WAF logs (S3 in ap-south-1, Object Lock) | **Mandatory from day one** (v3.1) — CERT-In 180-day retention in India |
| `cctv-audit` (security tooling) | Delegated administrator for GuardDuty, Security Hub, Config aggregation, IAM Access Analyzer, Inspector | **Mandatory from day one** (v3.1) |

Set up the accounts with **AWS Control Tower** (landing zone creates the log-archive and audit accounts and baseline guardrails automatically).

**Service control policies:** deny use of regions other than ap-south-1, ap-south-2 and us-east-1 (needed for CloudFront certificates and WAF), with the usual exemptions for global services (IAM, Organizations, Route 53, CloudFront, Support, billing); deny disabling CloudTrail, GuardDuty or Config; deny root-user actions; **AI services opt-out policy** so Textract does not keep KYC and financial documents for service improvement.

**Human access:** IAM Identity Center with MFA and role-based permission sets (Admin, DevOps, Developer read-only in prod). No IAM users with long-lived access keys. Server access only through ECS Exec / Session Manager (no SSH, no bastion). **Break-glass:** root credentials of each account protected with hardware MFA, stored in a sealed process with two holders; any root sign-in raises an alarm.

### 5.2 Environments

| Environment | Where | Purpose | Data | Availability |
|---|---|---|---|---|
| Local | Developer laptop (Docker Compose) | Development | Seed data | — |
| Dev | `cctv-nonprod` | Integration of merged code; automatic deploy on every merge | Synthetic data | Single AZ, runs weekdays 08:00 – 22:00 |
| Staging / UAT | `cctv-nonprod` | Production-like testing, UAT, load and security tests | Anonymised or synthetic data only | Single AZ, on during business hours and test windows. For the load test and failover test (weeks 21 – 22) staging is temporarily sized like production and switched to Multi-AZ, otherwise results do not represent production |
| Production | `cctv-prod` | Live service | Real data | Multi-AZ, 24 × 7 |

Production data is never copied to non-production without anonymisation.

---

## 6. Network Design

### 6.1 VPC and subnets (production)

| Subnet tier | AZ ap-south-1a | AZ ap-south-1b | Contains |
|---|---|---|---|
| Public | 10.20.0.0/24 | 10.20.1.0/24 | ALB, NAT Gateways |
| Private app | 10.20.10.0/23 | 10.20.12.0/23 | ECS Fargate tasks |
| Private data | 10.20.20.0/24 | 10.20.21.0/24 | RDS, ElastiCache |

Non-production uses `10.10.0.0/16` with the same layout. A third AZ (ap-south-1c) can be added later without redesign.

**VPC endpoints:** S3 gateway endpoint (free) from day one. Interface endpoints (ECR, Secrets Manager, CloudWatch Logs, Textract) added when NAT data charges exceed their cost — until then, image pulls, logs and secrets go through NAT, so NAT data processing is budgeted above the 100 GB first assumed (Section 13).

**Time sync:** all tasks and databases use the Amazon Time Sync Service (NTP) — needed for log correlation and CERT-In.

### 6.2 Security groups

| Security group | Inbound allowed | From |
|---|---|---|
| `sg-alb` | 443 | CloudFront origin-facing managed prefix list only |
| `sg-web` (portal-web, admin-web) | 3000 | `sg-alb` |
| `sg-api` | 4000 | `sg-alb` |
| `sg-worker` | none | — |
| `sg-data-service` | 8000 | `sg-api`, `sg-worker` |
| `sg-rds` | 5432 | `sg-api`, `sg-worker`, `sg-data-service` |
| `sg-redis` | 6379 | `sg-api`, `sg-worker`, `sg-data-service` |

The ALB also requires a secret `X-Origin-Verify` header that only CloudFront adds, so the ALB cannot be used directly even from inside AWS. **Option to evaluate in sprint 1:** CloudFront **VPC origins**, which let CloudFront reach an internal ALB in private subnets — no public ALB, no public IPv4 charges for it, and no shared header secret to rotate.

### 6.3 Domains and routing

| Hostname (example) | CloudFront behaviour | ALB target | Notes |
|---|---|---|---|
| `www.<domain>`, `app.<domain>` | Cache `/_next/static/*` for 1 year; pages not cached | `tg-portal-web` | Customer and partner portal, public pages |
| `admin.<domain>` | No cache; admin WAF ACL (optional India-only / office IP allow-list) | `tg-admin-web` | Admin console |
| `api.<domain>` | Caching disabled; all HTTP methods; WebSocket on `/socket.io/*`; origin read timeout 60 s | `tg-api` | REST, Swagger, webhooks, sockets |

ALB listener rules route by host header. Target-group health checks: `/health/ready` (api), `/api/health` (web apps). Deregistration delay 30 s. No stickiness (WebSocket-only transport).

File uploads and downloads go **directly to S3** using presigned URLs, so large files never pass through the API.

---

## 7. Compute — ECS Fargate Services

| Service | Task size (vCPU / memory) | Desired / min / max | Scaling rule | Deployment |
|---|---|---|---|---|
| `api` | 1 / 2 GB | 2 / 2 / 10 | CPU 60% target **and** 1,000 requests per target per minute | Blue/green (ECS native) with automatic rollback on alarms |
| `worker` | 0.5 / 1 GB | 2 / 2 / 8 | BullMQ waiting jobs > 500 → add task (custom metric) | Rolling, circuit breaker |
| `portal-web` | 0.5 / 1 GB | 2 / 2 / 6 | CPU 60% target | Rolling, circuit breaker |
| `admin-web` | 0.25 / 0.5 GB | 2 / 2 / 3 | CPU 60% target | Rolling, circuit breaker |
| `data-service` | 1 / 2 GB | 1 / 1 / 4 | `py.*` queue depth | Rolling |

- **data-service exception:** it runs as a single task because it only does background jobs; the API never waits on it for a user request (synchronous calls have a 5-second timeout and fallback). If any synchronous use becomes user-facing, set min = 2. If proposal T-1 is approved, this service is not deployed in v1.
- Images are built for **ARM64 (Graviton)**. Fargate Spot is used only where confirmed to support the image architecture (check at sprint 0; non-prod workers are the main candidate).
- Each service has its own **task IAM role** with only the permissions it needs (Section 11).
- Secrets are injected from Secrets Manager into the task definition, never baked into images.
- Container Insights and the OpenTelemetry collector sidecar are enabled.
- Graceful shutdown: api drains WebSockets (clients reconnect to another task); workers finish the current job within 60 s before stopping.
- **Database migrations** run as a one-off ECS task (`prisma migrate deploy`) in the pipeline before the new api version starts. Migrations must be backward compatible (expand → migrate → contract).

---

## 8. Database — Amazon RDS for PostgreSQL

| Setting | Value |
|---|---|
| Engine | PostgreSQL 17 (latest minor) — or 18 if proposal T-3 is approved; extensions: `postgis`, `pg_stat_statements`, `pgcrypto`, `pg_partman` |
| Instance | Launch: `db.t4g.large` Multi-AZ → growth: `db.m7g.large` / `db.m7g.xlarge`. **Note:** T-class instances are burstable and RDS runs them in *Unlimited* mode, so sustained CPU above the baseline is billed as extra credits. Alarm on `CPUSurplusCreditsCharged`; if it is regularly non-zero, move to `db.m7g.large` (about US$ 60 – 80/month more with Multi-AZ) |
| Storage | gp3, 100 GB, autoscaling to 500 GB, encrypted with KMS |
| High availability | Multi-AZ standby with automatic failover (typically 1 – 2 minutes) |
| Backups | Automated backups with point-in-time recovery, 14 days; **cross-Region automated backup replication** to ap-south-2 (point-in-time restore in Hyderabad, RPO of minutes); AWS Backup daily copy to ap-south-2 (35 days) and monthly copies (12 months). Snapshot copies use a **multi-Region KMS key** so they can be restored in ap-south-2 |
| Parameters | `rds.force_ssl = 1`, `log_min_duration_statement = 500 ms`, `shared_preload_libraries = pg_stat_statements` |
| Credentials | Master password **managed by RDS in Secrets Manager** (automatic rotation), used only by DevOps break-glass; separate DB roles: `app_rw` (api/worker, subject to row-level security), `app_admin` (admin/worker paths, `BYPASSRLS`), `analytics_ro` (data-service reads, limited views), `geo_etl` (staging schema only) — each with its own Secrets Manager secret and 30-day rotation (alternating-users rotation so connections never break) |
| Monitoring | CloudWatch Database Insights / Performance Insights, Enhanced Monitoring |
| Connections | Prisma pool of 10 per task; add **RDS Proxy** when task count or connection churn grows |
| Read scaling | Read replica for reports and data-service at growth stage |
| Protection | Deletion protection on; final snapshot required; no public access |

**Later option:** Aurora PostgreSQL (also supports PostGIS) when storage or read load grows a lot.

---

## 9. Cache and Queues — Amazon ElastiCache

| Setting | Value |
|---|---|
| Engine | Valkey 8 (Redis-compatible, open source, lower cost) — proposal T-2 drops the Redis OSS option |
| Topology | Cluster mode disabled; 1 primary + 1 replica in another AZ; automatic failover |
| Node | `cache.t4g.small` at launch → `cache.m7g.large` at growth |
| Security | TLS in transit, encryption at rest, AUTH/RBAC user, `sg-redis` only |
| Eviction | `maxmemory-policy noeviction` (**required** by BullMQ: queue data must never be evicted) |
| Backups | Daily snapshot, 7 days |
| Resilience | Replication is asynchronous, so a failover can lose the last second of queue writes. The database is still the source of truth: the SLA sweeper, stuck-ticket sweeper and outbox re-create pending work from PostgreSQL |

---

## 10. Storage — Amazon S3

| Bucket (prod) | Contents | Encryption | Lifecycle | Access |
|---|---|---|---|---|
| `cctv-prod-partner-docs` | KYC and financial documents, engineer ID proofs | SSE-KMS (documents key) | Versioning; non-current versions deleted after 90 days; **replicated to ap-south-2** | api (presign), data-service (read for Textract) |
| `cctv-prod-ticket-media` | Job photos and videos, issue attachments | SSE-KMS (media key) | Standard → Standard-IA at 90 days → Glacier Instant Retrieval at 1 year → delete at 7 years; `incoming/` prefix (unlinked uploads) deleted after 1 day; **replicated to ap-south-2** (photos are completion evidence) | api (presign), worker (thumbnails) |
| `cctv-prod-exports` | Generated reports | SSE-KMS | Delete after 7 days | data-service (write), api (presign download) |
| `cctv-prod-logs` | ALB, CloudFront and WAF logs (WAF logs for the CloudFront web ACL are delivered from us-east-1 into this ap-south-1 bucket, so they are stored in India) | SSE-S3 | Delete after 1 year (minimum 180 days, CERT-In); copied to the log-archive account | Log delivery only |
| `cctv-tfstate-<account>` | Terraform state | SSE-KMS, versioning | Keep | DevOps role only |

All buckets: Block Public Access on, bucket policies require TLS, object ownership enforced. Downloads are denied until GuardDuty tags the object as clean.

---

## 11. Identity, Secrets and Security on AWS

### 11.1 Task IAM roles (least privilege)

| Role | Allowed |
|---|---|
| `api-task` | S3 put/get on `partner-docs/*` and `ticket-media/*` (for presigning); KMS encrypt/decrypt on documents and media keys; read own secrets |
| `worker-task` | SES send email; S3 get on media; read own secrets |
| `data-service-task` | Textract analyse document; S3 get on `partner-docs/*`; S3 put on `exports/*`; read own secrets |
| `github-deploy-nonprod` | ECR push; ECS update services and run migration task in non-prod; pass only task roles |
| `github-deploy-prod` | Same for prod; assumable only from the GitHub `production` environment with required reviewers |

GitHub Actions authenticates with **OIDC** (no stored AWS keys).

### 11.2 Secrets (per environment)

`cctv/<env>/db`, `cctv/<env>/jwt-signing-keys`, `cctv/<env>/redis-auth`, `cctv/<env>/msg91`, `cctv/<env>/kyb-provider`, `cctv/<env>/google-maps-server-key`, `cctv/<env>/fcm-service-account`, `cctv/<env>/webhook-secrets`, `cctv/<env>/internal-service-jwt`. Production secrets critical for recovery are replicated to ap-south-2.

### 11.3 WAF rules

| Rule | Scope | Action |
|---|---|---|
| AWS managed Core rule set, Known bad inputs, SQL injection, Amazon IP reputation | All | Block |
| Anonymous IP list | Admin | Block |
| Rate limit 2,000 requests / 5 min per IP | All | Block (temporary) |
| Rate limit 20 requests / 5 min per IP on `/api/v1/auth/otp/send` | API | Block — stops OTP/SMS abuse |
| Rate limit 10 requests / 5 min per IP on `/api/v1/auth/login` | API, Admin | Block |
| Optional geo rule: India only | Admin | Block others |
| Bot Control (optional, extra cost) | Portal | Count, then block |

### 11.4 Security services checklist

- CloudTrail organisation trail to the log-archive account (S3 Object Lock, **1-year retention, minimum 180 days in India**); GuardDuty (including S3 and malware protection); Security Hub with AWS Foundational Security Best Practices; AWS Config rules; IAM Access Analyzer; Amazon Inspector for ECR images — all with the `cctv-audit` account as delegated administrator.
- KMS keys with yearly rotation; encryption at rest for RDS, ElastiCache, S3, ECR, CloudWatch Logs.
- Patching: Fargate platform managed by AWS; base images rebuilt weekly; RDS minor upgrades in a weekly maintenance window (Sunday 02:00 – 03:00 IST).

---

## 12. CI/CD Pipeline (GitHub Actions)

```mermaid
flowchart LR
  PR["Pull request"] --> CI["CI: lint, type-check, unit +<br/>integration tests, OpenAPI diff,<br/>secret scan, CodeQL, Trivy"]
  CI --> MERGE["Merge to main"]
  MERGE --> BUILD["Build ARM64 images<br/>tag = commit SHA<br/>push to ECR + scan"]
  BUILD --> DEV["Deploy dev:<br/>migrate, deploy, smoke test"]
  DEV --> STG["Promote same images to staging:<br/>migrate, deploy, Playwright E2E, ZAP"]
  STG --> TAG["Release tag v1.x.y"]
  TAG --> APPROVE{"Production approval<br/>2 reviewers"}
  APPROVE --> PROD["Deploy prod:<br/>migration task, blue/green api,<br/>rolling others"]
  PROD --> VERIFY["Smoke tests + alarms watch<br/>auto-rollback on failure"]
```

| Workflow | Trigger | Steps |
|---|---|---|
| `ci.yml` | Every pull request | Turborepo-affected builds; ESLint, tsc, Ruff, mypy, `dart analyze`; Jest, Vitest, pytest, flutter test; Testcontainers integration tests; OpenAPI breaking-change check (`oasdiff`); gitleaks; CodeQL; Trivy filesystem scan |
| `deploy-nonprod.yml` | Merge to `main` | Build and push images → Trivy image scan (fail on critical) → dev migrate + deploy + smoke → staging promote + E2E + ZAP baseline |
| `deploy-prod.yml` | Tag `v*` | Environment approval → same image SHAs (no rebuild) → migration task → blue/green api → rolling web/worker/data-service → smoke tests → CloudWatch alarm watch for 15 min → automatic rollback |
| `infra.yml` | Changes in `infra/terraform` | fmt, validate, tflint, Checkov → `terraform plan` posted on PR → apply non-prod on merge → apply prod after approval |
| `mobile.yml` | Changes in `mobile/` and tags | analyze + test → build Android AAB and iOS IPA per flavour → Firebase App Distribution (internal) → on tag: Fastlane to Play Console internal track and TestFlight → staged rollout 10% → 50% → 100% |

Terraform state: S3 backend with native lock file, one state per environment and stack (`network`, `security`, `data`, `compute`, `edge`).

**Rollback:** blue/green keeps the previous api version ready for instant switch-back; other services redeploy the previous image SHA. Database changes are backward compatible so rollback never needs a data restore.

---

## 13. Cost Estimate (indicative)

Prices are approximate on-demand rates for ap-south-1 as understood at the time of writing, in US$ per month; conversion at about ₹88 per US$. **Validate with the AWS Pricing Calculator before budgeting** — prices change and real usage will differ.

### 13.1 Production — recommended launch configuration

| Item | Configuration | US$ / month |
|---|---|---|
| ECS Fargate | api 2 × (1 vCPU, 2 GB); worker 2 × (0.5, 1); portal-web 2 × (0.5, 1); admin-web 2 × (0.25, 0.5); data-service 1 × (1, 2) | ~210 |
| RDS PostgreSQL | db.t4g.large Multi-AZ, 100 GB gp3, backups | ~240 |
| ElastiCache | cache.t4g.small primary + replica | ~50 |
| Application Load Balancer | 1 ALB + capacity units | ~25 |
| NAT Gateways | 2 (one per AZ) + ~100 GB processed (more until interface endpoints are added) | ~90 |
| Public IPv4 addresses (new in v3.1) | ALB and NAT addresses, ~US$ 3.65 each per month | ~15 |
| CloudFront | ~300 GB out + requests | ~40 |
| AWS WAF | 2 web ACLs + managed rules + requests + WAF logging | ~35 |
| S3 | ~300 GB + requests + replication of documents and media to ap-south-2 | ~20 |
| CloudWatch | Logs, metrics, alarms, dashboards, Container Insights, 3 canaries (canaries alone ~US$ 30) | ~100 |
| VPC Flow Logs (new in v3.1) | Delivered to S3, 180-day retention | ~10 |
| Security services | GuardDuty (+ malware scan), Security Hub, Config, CloudTrail, Inspector | ~45 |
| AWS Backup | Cross-region snapshot copies + RDS cross-Region automated backups | ~30 |
| Amazon Textract (new in v3.1) | ~150 pages/month of financial documents (forms + tables); varies with onboarding volume | ~10 |
| Other | Route 53, Secrets Manager, KMS, ECR, SES, X-Ray | ~25 |
| AWS Business Support (new in v3.1) | Greater of US$ 100 or 10% of usage; needed for a 99.9% production target (24 × 7 support, < 1 h response for production down) | ~100 |
| **Total production** | | **~1,045 (≈ ₹92,000)** |

v3.0 showed ~830; the difference is the support plan, public IPv4, flow logs, Textract, realistic CloudWatch and DR replication, which were missing.

### 13.2 Non-production (dev + staging, scheduled)

| Item | US$ / month |
|---|---|
| Fargate (small tasks, scaled to zero nights and weekends) | ~80 |
| RDS (db.t4g.small dev + db.t4g.medium staging, single-AZ, stopped on a schedule) | ~85 |
| ElastiCache (t4g.micro + t4g.small) — runs 24 × 7 (cannot be stopped) | ~35 |
| ALB (shared) + NAT (one, shared) — run 24 × 7 (cannot be stopped) | ~65 |
| Public IPv4 addresses | ~10 |
| CloudFront, WAF, CloudWatch, S3, other | ~65 |
| **Total non-production** | **~340 (≈ ₹30,000)** |

**What can really be switched off:** Fargate tasks (scale to zero) and RDS (stop). A stopped RDS instance **starts again automatically after 7 days**, so the stop is a scheduled job (EventBridge Scheduler stops it every evening and weekend). NAT Gateway, ALB and ElastiCache keep charging while they exist; only deleting them saves money, which is not worth it for daily use.

### 13.3 Options and growth

| Scenario | When | US$ / month | ≈ ₹ / month |
|---|---|---|---|
| **Lean pilot** (single-AZ database, one NAT, smaller tasks, Developer support) | One city, < 300 service requests/day | ~400 + ~160 non-prod | ~₹49,000 |
| **Recommended launch** (this document) | National launch, up to ~2,000 service requests/day | ~1,045 + ~340 non-prod | ~₹1,22,000 |
| **Growth** (bigger DB + read replica, more tasks, larger cache) | ~5,000 – 20,000 service requests/day | ~2,450 – 3,100 + ~400 non-prod | ~₹2.5 – 3.1 lakh |

"Requests/day" in this document always means **customer service requests (tickets)**, not HTTP requests.

**Lean pilot trade-off:** a single-AZ database means an AZ outage or database failure can cause up to about an hour of downtime while it is restored. Acceptable for a pilot, not for national launch.

### 13.4 Ways to reduce cost

| Measure | Typical saving |
|---|---|
| ARM64 (Graviton) for Fargate, RDS and ElastiCache | Already included in the prices above — not an extra saving |
| Compute Savings Plan (1 year) for Fargate after 3 months of stable usage | ~20% on Fargate |
| RDS and ElastiCache reserved instances (1 year) | ~30 – 40% on those services |
| **All commitments together** | Only Fargate, RDS and ElastiCache (~US$ 500 of the 1,045) can be committed, so the realistic saving is **~US$ 120 – 170/month, about 15 – 20% of production** (v3.0 said 25 – 35%) |
| Fargate Spot for data-service and non-prod workers | Up to ~70% on those tasks |
| Scheduled shutdown of dev and staging (Fargate and RDS only) | ~50% of non-prod Fargate and RDS |
| S3 lifecycle to Standard-IA and Glacier | ~40 – 70% on older media |
| 30-day CloudWatch log retention, archive to S3 (kept ≥ 180 days there for CERT-In) | Avoids log-cost growth |

### 13.5 Other running costs (non-AWS, indicative)

| Item | Indicative cost | Notes |
|---|---|---|
| SMS OTP and alerts (MSG91) | about ₹0.18 – 0.25 per SMS | DLT registration required; volume pricing |
| WhatsApp template messages | Meta per-message rates (utility messages are low-cost) + provider fee | Template approval required |
| Google Maps Platform | Free monthly usage caps per API, then per-1,000-request pricing | Restrict keys; cache geocodes in our database |
| KYB verification | Per check (GST, PAN, MCA, bank); quote from provider | One-time per partner plus yearly re-checks |
| Credit bureau reports (optional) | Per report; quote from provider | Only with partner consent |
| Firebase (push, Crashlytics) | Free | — |
| Apple Developer Program | US$ 99 per year | Organisation enrolment needs a D-U-N-S number |
| Google Play Console | US$ 25 one-time | Organisation account needs a D-U-N-S number |
| Mobile CI (Codemagic or GitHub macOS runners) | ~US$ 0 – 50 per month | iOS builds need macOS |
| Domain | ~₹1,000 – 2,000 per year | SSL certificates are free with ACM |
| Error monitoring (Sentry, optional) | ~US$ 26 per month | CloudWatch + Crashlytics may be enough |

---

## 14. Observability and Alerting

| Alarm | Threshold | Severity / action |
|---|---|---|
| ALB 5xx rate | > 1% for 5 minutes | Page on-call |
| API target response time p95 | > 1 s for 10 minutes | Warning |
| ECS running tasks below desired | 5 minutes | Page |
| RDS CPU | > 80% for 15 minutes | Warning |
| RDS free storage | < 20% | Warning |
| RDS connections | > 80% of max | Warning |
| ElastiCache memory | > 75% | Warning (with `noeviction`, writes fail at 100%) |
| BullMQ waiting jobs | > 1,000 for 10 minutes | Page |
| BullMQ failed jobs | > 50 in 15 minutes | Warning |
| Unassigned tickets older than 15 minutes | > 0 | Operations alert (business) |
| Webhook processing failures | > 10 in 15 minutes | Warning |
| Synthetic canary (login, create ticket) | 2 consecutive failures | Page |
| WAF blocked requests | > 5 × normal | Security review |
| GuardDuty high-severity finding | Any | Page security owner |
| AWS Budget | 80% and 100% of monthly budget | Email management and DevOps |
| RDS burst credits charged (`CPUSurplusCreditsCharged`) | > 0 for 3 days | Review instance class (Section 8) |
| Root user sign-in, CloudTrail or GuardDuty disabled | Any | Page security owner |
| SLO burn rate (document 02 §16) | Fast or slow burn | Page on-call |

### 14.1 Security incident response and CERT-In reporting (new in v3.1)

| Item | Rule |
|---|---|
| Point of contact | A named security point of contact (and deputy) registered with CERT-In before go-live |
| Severity | **S1** confirmed breach of personal data or system compromise · **S2** suspected compromise, malware, account takeover, DDoS affecting service · **S3** blocked attack, no impact |
| CERT-In clock | Reportable incidents (as listed in the CERT-In directions of April 2022, for example unauthorised access, data breach, malware, DDoS, website defacement) are reported to CERT-In **within 6 hours** of being noticed, using the CERT-In form; updates as the investigation continues |
| DPDP clock | If personal data is affected: affected users informed without delay; Data Protection Board informed, detailed report within 72 hours (legal to confirm). Partner agreement requires Partners to report leaks to us within 6 hours |
| Evidence | Logs kept ≥ 180 days in India (log-archive account); time-synchronised; GuardDuty findings and CloudTrail exported to the case file |
| Rota | On-call engineer → security point of contact → tech lead → sponsor; legal informed for S1 |
| Practice | Table-top exercise before go-live and once a year |

Dashboards: **Platform health** (traffic, latency, errors, tasks), **Data tier** (RDS, Redis), **Queues and notifications**, **Business live** (requests by status, unassigned, escalations — also shown in the Admin portal).

---

## 15. Backup and Disaster Recovery

| Failure | Protection | Data loss (RPO) | Time to recover (RTO) |
|---|---|---|---|
| One container crashes | ECS replaces the task automatically | None | Seconds |
| One Availability Zone fails | Multi-AZ RDS, ElastiCache replica, tasks in 2 AZs | None for the database; queue writes from the last second may be lost and are rebuilt from PostgreSQL | 1 – 2 minutes |
| Bad deployment | Blue/green switch-back, previous image | None | Minutes |
| Accidental data deletion or corruption | RDS point-in-time restore (14 days), S3 versioning | ≤ 5 minutes | ~1 hour |
| Whole Mumbai region unavailable (rare) | RDS cross-Region automated backups (point-in-time restore in Hyderabad), S3 replicas of documents and media, ECR replication, multi-Region KMS keys, replicated secrets; Terraform rebuild | **≤ 15 minutes** (v3.1, was ≤ 24 hours); ≤ 1 minute with a cross-region read replica (growth stage) | **≤ 12 hours** realistic for v1 (rebuild network, data and compute stacks, restore database, switch DNS); ≤ 4 hours once the DR stack is pre-built at growth stage |

**DR prerequisites (checked at sprint 0 and in the yearly game-day):** ACM certificate for the ALB in ap-south-2; Terraform stacks parameterised by region; confirm that Amazon Textract and SES production access are available in ap-south-2 (if not, document reading and email run from ap-south-1 or are paused during a regional DR event — a degraded but acceptable mode); CloudFront and WAF are global and only need a new origin.

- **Restore drills:** restore the production snapshot into an isolated environment every quarter; full DR game-day once a year.
- **Runbooks** in `docs/runbooks`: database restore, region failover, secret rotation, credential leak response, security incident and data breach response (CERT-In 6-hour and DPDP reporting steps, Section 14.1).

---

## 16. Mobile App Distribution

| Step | Android | iOS |
|---|---|---|
| Developer account | Google Play Console organisation account (D-U-N-S number) | Apple Developer Program organisation (D-U-N-S number) |
| Internal testing | Firebase App Distribution, Play internal track | TestFlight internal |
| Pilot | Play closed testing with pilot partners and engineers | TestFlight external |
| Release | Staged rollout 10% → 50% → 100% | Phased release over 7 days |
| Store requirements | Privacy policy URL, Data safety form, in-app and web **account deletion**, foreground-only location justification | App Privacy details, account deletion, location usage text |
| Push | Firebase project per environment | APNs key uploaded to Firebase |
| Versioning | Minimum supported version enforced via `/app/config` | Same |

**Start the D-U-N-S and store account process in week 1** — it can take 1 – 3 weeks.

---

## 17. Scaling Roadmap

| Stage | Load | Changes |
|---|---|---|
| 1. Pilot | < 300 requests/day, 1 city | Lean configuration |
| 2. National launch | Up to ~2,000 requests/day | This document's production configuration |
| 3. Growth | 5,000 – 20,000 requests/day | RDS `m7g.xlarge` + read replica, RDS Proxy, separate worker services per queue, larger ElastiCache, cross-region read replica for DR, Compute Savings Plan |
| 4. Scale | > 20,000 requests/day or new countries | Extract dispatch and notification services, Aurora PostgreSQL, monthly partitioning of tickets/events, event bus (EventBridge), consider ECS on EC2 or EKS |

---

## 18. First-Time Setup Runbook

1. Set up AWS Control Tower (AWS Organization, log-archive and audit accounts), then the `cctv-nonprod` and `cctv-prod` accounts, IAM Identity Center with MFA, break-glass root procedure, AI services opt-out policy, budgets and cost anomaly alerts; choose the AWS Support plan.
2. Register or delegate the platform domain to Route 53; request ACM certificates (us-east-1 for CloudFront, ap-south-1 for ALB).
3. Bootstrap Terraform state bucket per account.
4. Apply Terraform stacks in order: `security` (KMS, CloudTrail, GuardDuty, Config) → `network` → `data` (RDS, ElastiCache, S3) → `compute` (ECR, ECS cluster, ALB, services) → `edge` (CloudFront, WAF, Route 53 records).
5. Create secrets; set up SES domain (DKIM, SPF, DMARC) and request production access; register on the DLT platform and get MSG91 SMS templates approved; create Firebase projects; create restricted Google Maps keys.
6. Configure GitHub OIDC roles and `staging` / `production` environments with reviewers.
7. Run the first pipeline: build, migrate, deploy; load master data and run the pincode ETL job.
8. Turn on dashboards, alarms, canaries and chat notifications.
9. On staging: restore test, load test (k6), security scan and external penetration test.
10. Complete the go-live checklist below.

### 18.1 Go-live checklist

- [ ] Multi-AZ verified with a forced RDS failover test
- [ ] Backups verified with a restore test; cross-region copies present
- [ ] All alarms tested and routed to on-call
- [ ] WAF rules in block mode after a count-mode trial
- [ ] Pen-test findings: no critical or high open
- [ ] Secrets rotated from test values; no secrets in Git history
- [ ] SES out of sandbox; DLT templates live; WhatsApp templates approved
- [ ] Store listings approved; minimum app version configured
- [ ] Privacy policy, terms, consent texts and grievance contact published (legal reviewed)
- [ ] Runbooks written and on-call rota agreed (needed already for the pilot, week 14)
- [ ] Budget alerts active
- [ ] Hypercare plan for the first 4 weeks
- [ ] CERT-In point of contact registered; incident table-top done (14.1)
- [ ] Security logs confirmed in the log-archive account with ≥ 180-day retention
- [ ] Cross-region restore of the database in ap-south-2 tested; ECR and media replication verified
- [ ] Production master data and all-India pincode table loaded by the bootstrap task
