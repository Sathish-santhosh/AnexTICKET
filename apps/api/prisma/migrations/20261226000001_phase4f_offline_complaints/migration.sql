-- =============================================================================
-- Phase 4f: offline engineer sync + customer complaints
--   * ticket_attachments: status / device time of photos queued offline
--     (ADR 012: additive data is never discarded; the stage rule is checked
--     against the status the photo was taken in)
--   * complaints: owner AnexSECURE support, acknowledge in 48 h, resolve in 7 days;
--     one unresolved complaint per ticket (partial unique index)
--   * tickets.is_disputed: set while a complaint is unresolved; blocks auto-close
--   (idempotency_keys already exists since Phase 3 and is reused for engineer actions)
-- =============================================================================

-- AlterTable
ALTER TABLE "ticket_attachments"
  ADD COLUMN "captured_status" "ticket_status",
  ADD COLUMN "client_captured_at" TIMESTAMPTZ(6);

ALTER TABLE "tickets"
  ADD COLUMN "is_disputed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "complaints" (
  "id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "raised_by_user_id" UUID NOT NULL,
  "category" VARCHAR(20) NOT NULL,
  "description" VARCHAR(2000) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  "owner_user_id" UUID,
  "ack_due_at" TIMESTAMPTZ(6) NOT NULL,
  "resolve_due_at" TIMESTAMPTZ(6) NOT NULL,
  "acknowledged_at" TIMESTAMPTZ(6),
  "ack_note" VARCHAR(1000),
  "ack_breached_at" TIMESTAMPTZ(6),
  "resolve_breached_at" TIMESTAMPTZ(6),
  "resolution" VARCHAR(2000),
  "resolved_by_user_id" UUID,
  "closed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "complaints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "complaints_ticket_id_fkey" FOREIGN KEY ("ticket_id")
    REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "complaints_category_check"
    CHECK ("category" IN ('QUALITY', 'BEHAVIOUR', 'BILLING', 'DAMAGE', 'PRIVACY', 'OTHER')),
  CONSTRAINT "complaints_status_check" CHECK ("status" IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  CONSTRAINT "complaints_resolved_check"
    CHECK ("status" <> 'RESOLVED' OR ("resolution" IS NOT NULL AND "closed_at" IS NOT NULL))
);
CREATE INDEX "complaints_ticket_id_created_at_idx" ON "complaints"("ticket_id", "created_at");
CREATE INDEX "complaints_status_created_at_idx" ON "complaints"("status", "created_at");
-- At most one unresolved complaint per ticket
CREATE UNIQUE INDEX "complaints_one_unresolved_per_ticket" ON "complaints"("ticket_id") WHERE "status" <> 'RESOLVED';
-- Complaint SLA sweep
CREATE INDEX "complaints_ack_due_at_idx" ON "complaints"("ack_due_at")
  WHERE "status" = 'OPEN' AND "ack_breached_at" IS NULL;
CREATE INDEX "complaints_resolve_due_at_idx" ON "complaints"("resolve_due_at")
  WHERE "status" <> 'RESOLVED' AND "resolve_breached_at" IS NULL;
