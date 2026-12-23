# Phase 3 — Customer & Requests

Scope: customer self-service (profile, sites, devices), raising service requests, the admin triage queue, the rate card, live updates and customer notifications.
Flow rules come from [`ANEXTICKET_V4_FLOW_SPEC.md`](./ANEXTICKET_V4_FLOW_SPEC.md). Swagger at `http://localhost:4000/api/docs` is the field-level reference; this page covers rules and behaviour.

All routes are under `/api/v1` and return `{ "data": ... }`. Validation errors return `422 VALIDATION_ERROR`.

## 1. Rules that apply everywhere

- **Admin-first triage.** A new request is written as `CREATED` and moved to `ADMIN_TRIAGE` in the same transaction. Partner allocation (Phase 4) only starts from the admin queue.
- **White-label.** Customer ticket responses never contain `partnerId`, `partnerName`, `legalName`, `gstin` or `partnerPhone` (`CUSTOMER_FORBIDDEN_TICKET_KEYS` in `@anexticket/shared`). The customer sees the engineer's first name and AnexSECURE ID only. The e2e suite asserts this.
- **Ownership.** A customer reading another customer's site, device or ticket gets `404`, not `403`, so IDs cannot be probed.
- **Audit.** Every write (profile, site, contact, device, ticket create/cancel, photo, rate card) is recorded in the hash-chained `audit_logs`.
- **Timeline.** `ticket_events` is append-only (database trigger). Each event has `visibleToCustomer`; the customer timeline shows only those.

## 2. Customer profile, sites and devices

Permissions: `customer:read_own` for reads, `customer:manage_own` for writes.

| Method | Path | Notes |
|---|---|---|
| GET / PATCH | `/customers/me` | Profile. Email must be unique (`EMAIL_IN_USE`). |
| GET / POST | `/customers/me/sites` | Address, pincode, optional map pin. Pin must be inside India. |
| GET / PATCH / DELETE | `/customers/me/sites/:siteId` | DELETE archives. Refused with `SITE_HAS_OPEN_REQUESTS` while the site has open requests. Archiving the default site moves the default to another active site. PATCH cannot unset the default directly (`DEFAULT_SITE_REQUIRED`); make another site the default instead. |
| POST | `/customers/me/sites/:siteId/contacts` | On-site contacts (limit enforced: `CONTACT_LIMIT`). |
| DELETE | `/customers/me/sites/:siteId/contacts/:contactId` | |
| GET / POST | `/customers/me/devices` | Device type and brand from the catalog (limit enforced: `DEVICE_LIMIT`). |
| PATCH / DELETE | `/customers/me/devices/:deviceId` | |
| GET | `/catalog` | Product lines, issue types, device types and brands, and the active rate card (`ticket:create`). |

Database: one default site per customer (partial unique index); `location geography(Point,4326)` is computed by trigger from lat/lng and indexed with GIST for Phase 4 distance search.

## 3. Raising a request

`POST /tickets` (`ticket:create`).

- **Body:** site, optional device (must belong to that site: `DEVICE_NOT_AT_SITE`), product line, issue type, description, priority answers, preferred date and slot, and `acceptRateCard: true`.
- **Ticket number:** `AS-<year>-<6 digits>` from the `ticket_no_seq` sequence.
- **Priority:** starts at the issue type's default and is only ever raised by the answers.
  - System down **and** security risk → `CRITICAL`.
  - Either one → at least `HIGH`.
  - 10 or more affected devices → at least `NORMAL`.
- **Preferred date:** today to today + 30 days, in India time (IST). Slots: `MORNING`, `AFTERNOON`, `EVENING`, `ANYTIME`.
- **Rate card:** the active lines for the product are copied into `rateCardSnapshot` with `rateCardAcceptedAt`, so later price changes never alter an existing request.
- **Idempotency:** optional `Idempotency-Key` header, 8–128 characters of `A-Z a-z 0-9 - _` (`INVALID_IDEMPOTENCY_KEY` otherwise). A retry with the same key and body returns the first ticket. The same key with a different body returns `409 IDEMPOTENCY_KEY_REUSED`.

### Photos

Allowed only while the request is `CREATED` or `ADMIN_TRIAGE`. Limits: 5 per request, 10 MB each, JPEG, PNG or WebP.

1. `POST /tickets/:ticketId/photos/presign`: returns a presigned S3 POST.
2. The client uploads straight to S3 (bucket `S3_BUCKET_TICKET_MEDIA`).
3. `POST /tickets/:ticketId/photos/:photoId/confirm`: the API checks magic bytes and runs the malware scan. A failed check returns `FILE_QUARANTINED` and the photo is never served.
4. `GET /tickets/:ticketId/photos/:photoId/url`: a short-lived download URL.

### Customer reads and cancel

| Method | Path | Notes |
|---|---|---|
| GET | `/tickets/my` | `status`: `OPEN`, `CLOSED` or `ALL` (default `ALL`), `page`, `pageSize` (max 100). |
| GET | `/tickets/:ticketId` | Detail with the customer timeline and customer status labels. |
| POST | `/tickets/:ticketId/cancel` | Reason required. Allowed in `CREATED` / `ADMIN_TRIAGE` only (`INVALID_STATUS` otherwise). |

Status changes use optimistic locking on `version`; a lost race returns `409 CONCURRENT_UPDATE`.

## 4. Admin triage queue

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/tickets` | `ticket:read_all` | `CRITICAL` first, then oldest first. `q` searches ticket number, pincode, customer name, phone and company. |
| GET | `/admin/tickets/:ticketId` | `ticket:read_all` | Full detail including the internal timeline. |
| GET | `/admin/tickets/:ticketId/photos/:photoId/url` | `ticket:read_all` | |
| POST | `/admin/tickets/:ticketId/cancel` | `ticket:cancel` | Operations Manager and Super Admin. Support Agent can read but not cancel. |

## 5. Rate card

| Method | Path | Permission |
|---|---|---|
| GET | `/admin/rate-card` | `settings:read` |
| PUT | `/admin/rate-card` | `settings:write` |

- Amounts are stored in paise (`pricePaise`); units are `VISIT`, `HOUR` or `ITEM`.
- `PUT` replaces the whole list. Lines left out are deactivated, not deleted, because old tickets keep their snapshot. Codes must be unique (`DUPLICATE_CODE`).
- The seed adds 9 starter lines across CCTV, Router, Firewall and OT Shield. Re-running the seed never overwrites admin edits. **The starter prices are placeholders until the business team confirms them.**

## 6. Live updates (socket.io)

- **Namespace:** `/realtime` on the API origin. Send the access token as `auth.token` in the handshake. It is verified exactly like the REST guard, including session revocation.
- **Rooms:** customers join `customer:<userId>`; admin users with `ticket:read_all` join `admin:tickets`.
- **Events:** `realtime.ready`, `customer.ticket.updated`, `admin.ticket.updated`, `realtime.error` (names in `REALTIME_EVENTS`, `@anexticket/shared`).
- **Payloads:** only "what changed" (ticket id, number, status, customer status label, timestamp); clients refetch over REST. Customer payloads never carry partner fields.
- **Multi-instance:** events go through the Valkey channel `anexticket:realtime`, so every API instance delivers to its own sockets.

## 7. Outbox and notifications

1. Every ticket write also inserts an `outbox_events` row in the same transaction (`ticket.created`, `ticket.status_changed`, `ticket.photo_added`).
2. The relay polls every `OUTBOX_POLL_MS` (default 1000 ms; `0` turns it off). It claims rows with `FOR UPDATE SKIP LOCKED`, so several instances can run safely.
3. For each event it publishes realtime, then sends notifications.
4. On failure the row is released and retried, up to 5 attempts.

Notifications go to the customer:

| Template | Channel | Sent on |
|---|---|---|
| `TICKET_RECEIVED_CUSTOMER` | Email | Request raised |
| `TICKET_STATUS_CUSTOMER` | SMS + Email | Status change (e.g. cancelled) |

- `notification_deliveries` has a unique key on (outbox event, user, channel), so a retried event never sends twice.
- Each delivery is stored as `SENT`, `SKIPPED` or `FAILED`.
- **SMS is `SKIPPED`, never faked as sent,** while any of these is true:
  - `NOTIFY_SMS_PROVIDER=console`;
  - the template's DLT ID is still `PENDING_DLT_REGISTRATION`;
  - `MSG91_AUTH_KEY` is empty.
- Email uses the SMTP settings (Mailpit at `http://localhost:8025` in dev).

### Going live with SMS

1. Register the status template on DLT. Variables: `{{ticketNo}}`, `{{statusLabel}}`, `{{noteLine}}`.
2. Store the approved DLT / MSG91 template ID on the `TICKET_STATUS_CUSTOMER` SMS template.
3. Set `NOTIFY_SMS_PROVIDER=msg91` and `MSG91_AUTH_KEY`, then restart the API.
4. Send one real SMS and check that it arrives. The MSG91 Flow request body has not been verified against the live MSG91 API yet.

## 8. Configuration

| Variable | Default | Purpose |
|---|---|---|
| `NOTIFY_SMS_PROVIDER` | `console` | `console` or `msg91` for ticket SMS |
| `OUTBOX_POLL_MS` | `1000` | Relay poll interval; `0` turns it off |
| `S3_BUCKET_TICKET_MEDIA` | `anexticket-local-ticket-media` | Request photos |
| `SMTP_*` | Mailpit | Ticket emails |

## 9. Local development notes

- **Photo uploads need LocalStack:** run `pnpm infra:up:s3`.
  - `infra/docker/localstack/init-buckets.sh` must keep LF line endings; `.gitattributes` enforces it.
  - With CRLF the buckets are never created and uploads fail with `NoSuchBucket`.
- **Mailpit runs with `MP_SMTP_DISABLE_RDNS=true`.** Without it every SMTP greeting waited about 8 s on reverse DNS, and email deliveries timed out.
- **Demo Operations Manager:** `ops@anexticket.local`, pre-enrolled TOTP; the password and TOTP secret are in the README.

## 10. Tests

E2E specs run against the `anexticket_test` database (see README → Quick Start step 6):

- `apps/api/test/phase3-customer-requests.e2e-spec.ts` covers:
  - profile, sites and devices, including ownership checks;
  - ticket create, priority and date rules, idempotency;
  - white-label response keys;
  - cancel rules (customer, admin, support denied), site archive rules;
  - photo upload, with spoofed files rejected;
  - the admin queue, permissions and the rate card.
- `apps/api/test/phase3-realtime.e2e-spec.ts` covers:
  - socket auth and room isolation (a customer never receives another customer's events);
  - admin events;
  - outbox to email and SMS delivery rows with no `FAILED` entries.

## 11. Pending items outside the code

| Item | Owner | Blocks |
|---|---|---|
| DLT SMS template approval | Business / compliance | Live ticket SMS |
| Rate card price confirmation | Business team | Production rate card |
| Firebase / FCM project | Ops | Push notifications (Phase 6 Android app) |
| Legal texts (terms, privacy) | Legal | Customer-facing copy. Until then pages show "Draft — pending legal review". |
| Pilot partner list (10 or more) | Business | Phase 4 allocation pilot |
