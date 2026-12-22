-- =============================================================================
-- Phase 4c: engineer field flow
--   ENGINEER_ASSIGNED -> ON_THE_WAY -> REACHED (GPS <= 300 m) -> IN_PROGRESS
--   (>= 1 BEFORE photo) -> PENDING_CONFIRMATION (AFTER photo + notes, OTP to
--   customer) -> COMPLETED (customer OTP or audited admin override).
--   ON_HOLD keeps a reason + note. Work photos reuse ticket_attachments with
--   stage BEFORE / AFTER. The completion OTP is stored only as an HMAC.
-- =============================================================================

-- AlterTable
ALTER TABLE "tickets"
  ADD COLUMN "on_the_way_at" TIMESTAMPTZ(6),
  ADD COLUMN "reached_at" TIMESTAMPTZ(6),
  ADD COLUMN "reached_latitude" DOUBLE PRECISION,
  ADD COLUMN "reached_longitude" DOUBLE PRECISION,
  ADD COLUMN "reached_distance_m" INTEGER,
  ADD COLUMN "work_started_at" TIMESTAMPTZ(6),
  ADD COLUMN "hold_reason" VARCHAR(40),
  ADD COLUMN "hold_note" VARCHAR(500),
  ADD COLUMN "held_at" TIMESTAMPTZ(6),
  ADD COLUMN "work_notes" VARCHAR(2000),
  ADD COLUMN "completion_otp_hash" VARCHAR(64),
  ADD COLUMN "completion_otp_sent_at" TIMESTAMPTZ(6),
  ADD COLUMN "completion_otp_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "completion_otp_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "completed_at" TIMESTAMPTZ(6),
  ADD COLUMN "completion_confirmed_by" VARCHAR(20),
  ADD COLUMN "completion_override_reason" VARCHAR(500);

ALTER TABLE "tickets"
  ADD CONSTRAINT "tickets_hold_reason_check" CHECK (
    "hold_reason" IS NULL OR "hold_reason" IN
      ('PARTS_REQUIRED', 'REVISIT_REQUIRED', 'CUSTOMER_ABSENT', 'SITE_NOT_ACCESSIBLE', 'OTHER')
  ),
  ADD CONSTRAINT "tickets_completion_confirmed_by_check" CHECK (
    "completion_confirmed_by" IS NULL OR "completion_confirmed_by" IN ('CUSTOMER_OTP', 'ADMIN_OVERRIDE')
  ),
  ADD CONSTRAINT "tickets_completion_otp_attempts_check" CHECK ("completion_otp_attempts" >= 0),
  ADD CONSTRAINT "tickets_reached_distance_m_check" CHECK ("reached_distance_m" IS NULL OR "reached_distance_m" >= 0);

-- Engineer job list: "my active jobs" by status
CREATE INDEX "tickets_engineer_id_status_idx" ON "tickets"("engineer_id", "status");
