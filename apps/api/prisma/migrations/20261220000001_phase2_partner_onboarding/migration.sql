-- =============================================================================
-- Phase 2: Partner KYB Onboarding, Documents, Encrypted Financials, Tiers,
-- PostGIS Precomputed Coverage Areas, Verified Engineers, Webhooks & RLS
-- =============================================================================

-- Enums
CREATE TYPE "document_scan_status" AS ENUM ('PENDING', 'CLEAN', 'QUARANTINED');
CREATE TYPE "document_review_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "partner_document_type" AS ENUM (
  'GST_CERTIFICATE', 'PAN_CARD', 'INCORPORATION_CERTIFICATE',
  'BANK_PROOF', 'ADDRESS_PROOF', 'FINANCIAL_STATEMENT', 'INSURANCE_POLICY', 'OTHER'
);
CREATE TYPE "kyb_check_type" AS ENUM ('GST', 'PAN', 'MCA', 'UDYAM', 'BANK');
CREATE TYPE "kyb_check_status" AS ENUM ('PENDING', 'PASSED', 'MANUAL_REVIEW', 'FAILED');
CREATE TYPE "engineer_document_type" AS ENUM (
  'PROFILE_PHOTO', 'AADHAAR_MASKED', 'ID_CARD', 'POLICE_VERIFICATION', 'CERTIFICATE'
);
CREATE TYPE "engineer_verification_status" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED');
CREATE TYPE "webhook_event_status" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- Partner Tiers reference table
CREATE TABLE "partner_tiers" (
  "code" "partner_tier_code" NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "default_max_open_tickets" INTEGER NOT NULL,
  "default_max_radius_km" INTEGER NOT NULL,
  "priority_weight" INTEGER NOT NULL,
  "min_verified_engineers" INTEGER NOT NULL DEFAULT 1,
  "description" VARCHAR(300),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_tiers_pkey" PRIMARY KEY ("code")
);

INSERT INTO "partner_tiers" ("code", "name", "default_max_open_tickets", "default_max_radius_km", "priority_weight", "min_verified_engineers", "description")
VALUES
  ('A', 'Tier A — Strategic Premier', 25, 50, 100, 3, 'Enterprise SLA premier partner with multi-product coverage and priority allocation.'),
  ('B', 'Tier B — Certified Standard', 12, 25, 70, 2, 'Verified regional service partner eligible for standard & critical tickets.'),
  ('C', 'Tier C — Onboarding Starter', 5, 10, 40, 1, 'New verified partner with starter concurrent capacity.')
ON CONFLICT ("code") DO NOTHING;

-- Partner Documents
CREATE TABLE "partner_documents" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "doc_type" "partner_document_type" NOT NULL,
  "bucket" VARCHAR(120) NOT NULL,
  "s3_key" VARCHAR(400) NOT NULL,
  "original_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "sha256" VARCHAR(64),
  "doc_number_masked" VARCHAR(60),
  "scan_status" "document_scan_status" NOT NULL DEFAULT 'PENDING',
  "review_status" "document_review_status" NOT NULL DEFAULT 'PENDING',
  "rejection_reason" VARCHAR(500),
  "expires_at" DATE,
  "uploaded_by_id" UUID,
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_documents_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "partner_documents_s3_key_key" ON "partner_documents"("s3_key");
CREATE INDEX "partner_documents_partner_id_doc_type_idx" ON "partner_documents"("partner_id", "doc_type");
CREATE INDEX "partner_documents_expires_at_review_status_idx" ON "partner_documents"("expires_at", "review_status");

-- Partner Services
CREATE TABLE "partner_services" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "service_category_code" VARCHAR(60) NOT NULL,
  "experience_years" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "notes" VARCHAR(300),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_services_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_services_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "partner_services_partner_id_service_category_code_key" ON "partner_services"("partner_id", "service_category_code");
CREATE INDEX "partner_services_service_category_code_is_active_idx" ON "partner_services"("service_category_code", "is_active");

-- Partner Status History
CREATE TABLE "partner_status_history" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "from_status" "partner_approval_status",
  "to_status" "partner_approval_status" NOT NULL,
  "actor_user_id" UUID,
  "note" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_status_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_status_history_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "partner_status_history_partner_id_created_at_idx" ON "partner_status_history"("partner_id", "created_at");

-- Partner Financials (AES-256-GCM encrypted fields; integer paise encrypted)
CREATE TABLE "partner_financials" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "bank_name" VARCHAR(120) NOT NULL,
  "account_holder_name" VARCHAR(150) NOT NULL,
  "bank_account_enc" TEXT NOT NULL,
  "bank_account_last4" VARCHAR(8) NOT NULL,
  "ifsc_enc" TEXT NOT NULL,
  "ifsc_prefix" VARCHAR(6) NOT NULL,
  "annual_turnover_paise_enc" TEXT NOT NULL,
  "net_worth_paise_enc" TEXT,
  "turnover_band" VARCHAR(60) NOT NULL,
  "financial_year" VARCHAR(12) NOT NULL,
  "extracted_figures_json" JSONB,
  "consent_given_at" TIMESTAMPTZ(6) NOT NULL,
  "consent_version" VARCHAR(20) NOT NULL DEFAULT 'v1.0',
  "review_status" "document_review_status" NOT NULL DEFAULT 'PENDING',
  "review_notes" VARCHAR(500),
  "reviewed_by_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_financials_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_financials_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "partner_financials_partner_id_key" ON "partner_financials"("partner_id");

-- KYB Verification Checks
CREATE TABLE "verification_checks" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "check_type" "kyb_check_type" NOT NULL,
  "status" "kyb_check_status" NOT NULL DEFAULT 'PENDING',
  "provider" VARCHAR(60) NOT NULL,
  "provider_ref" VARCHAR(120),
  "summary" JSONB,
  "raw_response_enc" TEXT,
  "checked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "verification_checks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "verification_checks_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "verification_checks_partner_id_check_type_idx" ON "verification_checks"("partner_id", "check_type");

-- Partner Coverage with precomputed PostGIS geography point & ST_Buffer polygon
CREATE TABLE "partner_coverage" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "pincode" CHAR(6) NOT NULL,
  "label" VARCHAR(120),
  "radius_km" INTEGER NOT NULL DEFAULT 10,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "center" geography(Point, 4326),
  "coverage_area" geography(Polygon, 4326),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_coverage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_coverage_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "partner_coverage_partner_id_pincode_key" ON "partner_coverage"("partner_id", "pincode");
CREATE INDEX "partner_coverage_pincode_is_active_idx" ON "partner_coverage"("pincode", "is_active");
CREATE INDEX "partner_coverage_area_gix" ON "partner_coverage" USING GIST ("coverage_area");
CREATE INDEX "partner_coverage_center_gix" ON "partner_coverage" USING GIST ("center");

-- Keep center & coverage_area automatically computed on INSERT/UPDATE
CREATE OR REPLACE FUNCTION compute_partner_coverage_geog()
RETURNS TRIGGER AS $$
BEGIN
  NEW.center := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326)::geography;
  NEW.coverage_area := ST_Buffer(NEW.center, NEW.radius_km * 1000.0);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_partner_coverage_geog
  BEFORE INSERT OR UPDATE OF latitude, longitude, radius_km ON "partner_coverage"
  FOR EACH ROW EXECUTE FUNCTION compute_partner_coverage_geog();

-- Partner Info Messages (INFO_REQUESTED Q&A thread)
CREATE TABLE "partner_info_messages" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "sender_user_id" UUID,
  "sender_side" VARCHAR(20) NOT NULL,
  "message" VARCHAR(1000) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_info_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_info_messages_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "partner_info_messages_partner_id_created_at_idx" ON "partner_info_messages"("partner_id", "created_at");

-- Engineers (white-labeled AnexSECURE ID + masked Aadhaar last 4 ONLY)
CREATE TABLE "engineers" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "anex_engineer_id" VARCHAR(20) NOT NULL,
  "employee_code" VARCHAR(40),
  "full_name" VARCHAR(150) NOT NULL,
  "phone" VARCHAR(20) NOT NULL,
  "email" VARCHAR(255),
  "photo_s3_key" VARCHAR(400),
  "aadhaar_last4" CHAR(4),
  "verification_status" "engineer_verification_status" NOT NULL DEFAULT 'PENDING',
  "rejection_reason" VARCHAR(500),
  "verified_by_id" UUID,
  "verified_at" TIMESTAMPTZ(6),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "engineers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "engineers_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "engineers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "engineers_user_id_key" ON "engineers"("user_id");
CREATE UNIQUE INDEX "engineers_anex_engineer_id_key" ON "engineers"("anex_engineer_id");
CREATE INDEX "engineers_partner_id_verification_status_idx" ON "engineers"("partner_id", "verification_status");

-- Engineer Documents
CREATE TABLE "engineer_documents" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "engineer_id" UUID NOT NULL,
  "doc_type" "engineer_document_type" NOT NULL,
  "bucket" VARCHAR(120) NOT NULL,
  "s3_key" VARCHAR(400) NOT NULL,
  "original_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "number_last4" VARCHAR(8),
  "scan_status" "document_scan_status" NOT NULL DEFAULT 'PENDING',
  "review_status" "document_review_status" NOT NULL DEFAULT 'PENDING',
  "expires_at" DATE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "engineer_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "engineer_documents_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "engineer_documents_s3_key_key" ON "engineer_documents"("s3_key");
CREATE INDEX "engineer_documents_partner_id_engineer_id_idx" ON "engineer_documents"("partner_id", "engineer_id");

-- Engineer Skills
CREATE TABLE "engineer_skills" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "engineer_id" UUID NOT NULL,
  "service_category_code" VARCHAR(60) NOT NULL,
  "level" VARCHAR(30) NOT NULL DEFAULT 'CERTIFIED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "engineer_skills_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "engineer_skills_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "engineer_skills_engineer_id_service_category_code_key" ON "engineer_skills"("engineer_id", "service_category_code");
CREATE INDEX "engineer_skills_partner_id_service_category_code_idx" ON "engineer_skills"("partner_id", "service_category_code");

-- Inbound Webhook Events (idempotent dedupe by provider + provider_event_id)
CREATE TABLE "webhook_events" (
  "id" UUID NOT NULL,
  "provider" VARCHAR(60) NOT NULL,
  "provider_event_id" VARCHAR(160) NOT NULL,
  "event_type" VARCHAR(120) NOT NULL,
  "payload" JSONB NOT NULL,
  "signature_valid" BOOLEAN NOT NULL DEFAULT false,
  "status" "webhook_event_status" NOT NULL DEFAULT 'RECEIVED',
  "error_message" VARCHAR(500),
  "processed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "webhook_events_provider_provider_event_id_key" ON "webhook_events"("provider", "provider_event_id");
CREATE INDEX "webhook_events_status_created_at_idx" ON "webhook_events"("status", "created_at");

-- =============================================================================
-- Enable PostgreSQL Row-Level Security (app.partner_id) on ALL partner-scoped tables
-- =============================================================================
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'partner_documents',
    'partner_services',
    'partner_status_history',
    'partner_financials',
    'verification_checks',
    'partner_coverage',
    'partner_info_messages',
    'engineers',
    'engineer_documents',
    'engineer_skills'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (
         current_setting(''app.partner_id'', true) IS NOT NULL
         AND current_setting(''app.partner_id'', true) <> ''''
         AND partner_id = NULLIF(current_setting(''app.partner_id'', true), '''')::uuid
       )',
      tbl || '_tenant_isolation',
      tbl
    );
  END LOOP;
END $$;

-- Least-privilege runtime role grants
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "partner_tiers", "partner_documents", "partner_services", "partner_status_history",
      "partner_financials", "verification_checks", "partner_coverage", "partner_info_messages",
      "engineers", "engineer_documents", "engineer_skills", "webhook_events"
    TO app_rw;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "partner_tiers", "partner_documents", "partner_services", "partner_status_history",
      "partner_financials", "verification_checks", "partner_coverage", "partner_info_messages",
      "engineers", "engineer_documents", "engineer_skills", "webhook_events"
    TO app_admin;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_ro') THEN
    GRANT SELECT ON TABLE
      "partner_tiers", "partner_documents", "partner_services", "partner_status_history",
      "partner_coverage", "engineers", "engineer_skills"
    TO analytics_ro;
    -- Explicitly deny sensitive financial & raw KYB tables to analytics_ro
    REVOKE ALL ON TABLE "partner_financials", "verification_checks", "webhook_events" FROM analytics_ro;
  END IF;
END $$;

-- Backfill partner_services for existing partners from partners.service_categories
INSERT INTO "partner_services" ("id", "partner_id", "service_category_code", "experience_years", "is_active")
SELECT
  gen_random_uuid(),
  p.id,
  cat,
  1,
  true
FROM "partners" p,
     unnest(p.service_categories) AS cat
ON CONFLICT ("partner_id", "service_category_code") DO NOTHING;
