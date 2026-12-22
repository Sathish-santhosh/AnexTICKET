-- =============================================================================
-- Phase 4d: quotes for extra work, customer rating + 72 h auto-close, SLA clocks
--   * ticket_quotes: one PENDING quote per ticket at a time (partial unique index);
--     lines are a validated JSON array, totals computed by the API (paise, GST incl.)
--   * tickets: rating, close reason, SLA due / breach / reminder / escalation times
-- =============================================================================

-- AlterTable
ALTER TABLE "tickets"
  ADD COLUMN "rating_stars" SMALLINT,
  ADD COLUMN "rating_comment" VARCHAR(1000),
  ADD COLUMN "rated_at" TIMESTAMPTZ(6),
  ADD COLUMN "close_reason" VARCHAR(20),
  ADD COLUMN "sla_assign_due_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_reach_due_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_complete_due_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_assign_breached_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_reach_breached_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_complete_breached_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_remind_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_escalate_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_reminded_at" TIMESTAMPTZ(6),
  ADD COLUMN "sla_escalated_at" TIMESTAMPTZ(6);

ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_rating_stars_check" CHECK ("rating_stars" IS NULL OR "rating_stars" BETWEEN 1 AND 5),
  ADD CONSTRAINT "tickets_close_reason_check" CHECK ("close_reason" IS NULL OR "close_reason" IN ('RATED', 'AUTO_72H'));

-- Auto-close sweep: completed tickets by completion time
CREATE INDEX "tickets_status_completed_at_idx" ON "tickets"("status", "completed_at");

-- CreateTable
CREATE TABLE "ticket_quotes" (
  "id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "quote_no" INTEGER NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "lines" JSONB NOT NULL,
  "total_paise" INTEGER NOT NULL,
  "note" VARCHAR(500),
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at" TIMESTAMPTZ(6),
  "decided_by_user_id" UUID,
  "reject_reason" VARCHAR(500),

  CONSTRAINT "ticket_quotes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ticket_quotes_ticket_id_fkey" FOREIGN KEY ("ticket_id")
    REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ticket_quotes_status_check" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  CONSTRAINT "ticket_quotes_total_paise_check" CHECK ("total_paise" >= 0),
  CONSTRAINT "ticket_quotes_lines_array_check" CHECK (jsonb_typeof("lines") = 'array')
);
CREATE UNIQUE INDEX "ticket_quotes_ticket_id_quote_no_key" ON "ticket_quotes"("ticket_id", "quote_no");
-- At most one quote waiting for the customer per ticket
CREATE UNIQUE INDEX "ticket_quotes_one_pending_per_ticket" ON "ticket_quotes"("ticket_id") WHERE "status" = 'PENDING';

-- SLA sweep: open tickets by their next SLA time
CREATE INDEX "tickets_sla_remind_at_idx" ON "tickets"("sla_remind_at") WHERE "sla_reminded_at" IS NULL;
CREATE INDEX "tickets_sla_escalate_at_idx" ON "tickets"("sla_escalate_at") WHERE "sla_escalated_at" IS NULL;
