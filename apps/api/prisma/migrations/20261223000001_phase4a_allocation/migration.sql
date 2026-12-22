-- =============================================================================
-- Phase 4a: admin-first partner allocation (ADMIN_TRIAGE -> ALLOCATED)
--   * tickets: who allocated, when, with what note
--   * partner_customer_blocks: partners that must never be offered a customer
--   * partners: open_ticket_count can never go negative or above capacity
-- Partner search uses the existing partner_coverage.center / coverage_area
-- (GIST indexed, kept by trg_partner_coverage_geog) and tickets.location.
-- =============================================================================

-- AlterTable
ALTER TABLE "tickets"
  ADD COLUMN "allocated_at" TIMESTAMPTZ(6),
  ADD COLUMN "allocated_by_user_id" UUID,
  ADD COLUMN "allocation_note" VARCHAR(500);

-- Capacity guard: the allocate UPDATE increments only while below capacity;
-- this constraint is the last line of defence against drift.
ALTER TABLE "partners"
  ADD CONSTRAINT "partners_open_ticket_count_check" CHECK ("open_ticket_count" >= 0);

-- CreateTable
CREATE TABLE "partner_customer_blocks" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "created_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "partner_customer_blocks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_customer_blocks_partner_id_fkey" FOREIGN KEY ("partner_id")
    REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_customer_blocks_customer_id_fkey" FOREIGN KEY ("customer_id")
    REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "partner_customer_blocks_partner_id_customer_id_key"
  ON "partner_customer_blocks"("partner_id", "customer_id");
CREATE INDEX "partner_customer_blocks_customer_id_idx" ON "partner_customer_blocks"("customer_id");

-- Partner-scoped table: same tenant isolation policy as the other partner tables
ALTER TABLE "partner_customer_blocks" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "partner_customer_blocks_tenant_isolation" ON "partner_customer_blocks"
  USING (
    current_setting('app.partner_id', true) IS NOT NULL
    AND current_setting('app.partner_id', true) <> ''
    AND partner_id = NULLIF(current_setting('app.partner_id', true), '')::uuid
  );

-- Least-privilege runtime role grants
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT SELECT ON TABLE "partner_customer_blocks" TO app_rw;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "partner_customer_blocks" TO app_admin;
  END IF;
END $$;
