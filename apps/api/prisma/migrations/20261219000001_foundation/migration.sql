-- =============================================================================
-- AnexTicket Phase 1 Foundation Migration
-- PostgreSQL 17 + PostGIS 3.5
-- Includes: extensions, schemas, identity/RBAC/sessions, partner tenant stub
-- with Row-Level Security (ADR-011), append-only hash-chained audit_logs,
-- transactional outbox_events, idempotency_keys, master data & geo.pincodes.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS geo;
CREATE SCHEMA IF NOT EXISTS geo_staging;
CREATE SCHEMA IF NOT EXISTS analytics;
CREATE SCHEMA IF NOT EXISTS docintel;

-- Ensure least-privilege roles exist even in fresh CI databases
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    CREATE ROLE app_rw NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
    CREATE ROLE app_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_ro') THEN
    CREATE ROLE analytics_ro NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END
$$;

-- Enums
CREATE TYPE "user_type" AS ENUM ('ADMIN', 'PARTNER_USER', 'ENGINEER', 'CUSTOMER');
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'SUSPENDED', 'INACTIVE', 'PENDING');
CREATE TYPE "partner_approval_status" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED');
CREATE TYPE "partner_status" AS ENUM ('ACTIVE', 'SUSPENDED', 'INACTIVE');
CREATE TYPE "partner_tier_code" AS ENUM ('A', 'B', 'C');
CREATE TYPE "otp_purpose" AS ENUM ('LOGIN', 'ARRIVAL', 'COMPLETION');
CREATE TYPE "priority_level" AS ENUM ('CRITICAL', 'HIGH', 'NORMAL', 'LOW');
CREATE TYPE "sla_calendar_type" AS ENUM ('BUSINESS_HOURS', 'ALWAYS_24X7');

-- Users
CREATE TABLE "users" (
  "id" UUID NOT NULL,
  "user_type" "user_type" NOT NULL,
  "phone" VARCHAR(20),
  "email" VARCHAR(255),
  "full_name" VARCHAR(150) NOT NULL,
  "password_hash" TEXT,
  "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
  "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
  "totp_secret_enc" TEXT,
  "preferred_language" VARCHAR(5) NOT NULL DEFAULT 'en',
  "session_epoch" INTEGER NOT NULL DEFAULT 1,
  "failed_login_count" INTEGER NOT NULL DEFAULT 0,
  "locked_until" TIMESTAMPTZ(6),
  "last_login_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMPTZ(6),
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_user_type_status_idx" ON "users"("user_type", "status");

-- Roles & Permissions
CREATE TABLE "roles" (
  "id" UUID NOT NULL,
  "code" VARCHAR(60) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "description" VARCHAR(300),
  "scope" "user_type" NOT NULL,
  "is_system" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

CREATE TABLE "permissions" (
  "id" UUID NOT NULL,
  "code" VARCHAR(80) NOT NULL,
  "description" VARCHAR(250) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

CREATE TABLE "role_permissions" (
  "role_id" UUID NOT NULL,
  "permission_id" UUID NOT NULL,
  CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id", "permission_id"),
  CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "user_roles" (
  "user_id" UUID NOT NULL,
  "role_id" UUID NOT NULL,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id", "role_id"),
  CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Sessions (Refresh token rotation with family reuse detection)
CREATE TABLE "sessions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "family_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "parent_id" UUID,
  "replaced_by_token_enc" TEXT,
  "grace_expires_at" TIMESTAMPTZ(6),
  "device_id" VARCHAR(128),
  "ip_address" VARCHAR(64),
  "user_agent" VARCHAR(512),
  "rotated_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "last_active_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");
CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions"("user_id", "revoked_at");
CREATE INDEX "sessions_family_id_idx" ON "sessions"("family_id");

-- OTP requests
CREATE TABLE "otp_requests" (
  "id" UUID NOT NULL,
  "phone" VARCHAR(20) NOT NULL,
  "purpose" "otp_purpose" NOT NULL,
  "otp_hash" VARCHAR(128) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "ip_address" VARCHAR(64),
  "device_id" VARCHAR(128),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "otp_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "otp_requests_phone_purpose_created_at_idx" ON "otp_requests"("phone", "purpose", "created_at");

-- Login attempts
CREATE TABLE "login_attempts" (
  "id" UUID NOT NULL,
  "user_id" UUID,
  "identifier" VARCHAR(255) NOT NULL,
  "method" VARCHAR(30) NOT NULL,
  "success" BOOLEAN NOT NULL,
  "reason" VARCHAR(120),
  "ip_address" VARCHAR(64),
  "user_agent" VARCHAR(512),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "login_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "login_attempts_identifier_created_at_idx" ON "login_attempts"("identifier", "created_at");

-- Partner tenant stub (anchors RLS from Phase 1)
CREATE TABLE "partners" (
  "id" UUID NOT NULL,
  "legal_name" VARCHAR(200) NOT NULL,
  "trade_name" VARCHAR(200),
  "entity_type" VARCHAR(60) NOT NULL,
  "gstin" VARCHAR(20),
  "pan" VARCHAR(15),
  "approval_status" "partner_approval_status" NOT NULL DEFAULT 'DRAFT',
  "status" "partner_status" NOT NULL DEFAULT 'ACTIVE',
  "tier" "partner_tier_code" NOT NULL DEFAULT 'C',
  "max_open_tickets" INTEGER NOT NULL DEFAULT 5,
  "max_radius_km" INTEGER NOT NULL DEFAULT 10,
  "open_ticket_count" INTEGER NOT NULL DEFAULT 0,
  "documents_valid" BOOLEAN NOT NULL DEFAULT false,
  "rating_avg" DECIMAL(3,2) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "partners_gstin_key" ON "partners"("gstin");
CREATE INDEX "partners_approval_status_status_idx" ON "partners"("approval_status", "status");

CREATE TABLE "partner_users" (
  "id" UUID NOT NULL,
  "partner_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "title" VARCHAR(80),
  "is_owner" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "partner_users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_users_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "partner_users_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "partner_users_user_id_key" ON "partner_users"("user_id");
CREATE INDEX "partner_users_partner_id_idx" ON "partner_users"("partner_id");

-- Audit logs (append-only, hash-chained)
CREATE TABLE "audit_logs" (
  "id" BIGSERIAL NOT NULL,
  "actor_user_id" UUID,
  "action" VARCHAR(120) NOT NULL,
  "entity" VARCHAR(80) NOT NULL,
  "entity_id" VARCHAR(100),
  "before" JSONB,
  "after" JSONB,
  "reason" VARCHAR(500),
  "ip_address" VARCHAR(64),
  "user_agent" VARCHAR(512),
  "request_id" VARCHAR(100),
  "prev_hash" VARCHAR(64) NOT NULL,
  "row_hash" VARCHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- Prevent any UPDATE or DELETE on audit_logs (tamper protection)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_no_update
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Transactional outbox
CREATE TABLE "outbox_events" (
  "id" UUID NOT NULL,
  "aggregate" VARCHAR(80) NOT NULL,
  "aggregate_id" VARCHAR(100) NOT NULL,
  "type" VARCHAR(120) NOT NULL,
  "payload" JSONB NOT NULL,
  "traceparent" VARCHAR(128),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "published_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "outbox_events_published_at_created_at_idx" ON "outbox_events"("published_at", "created_at");
CREATE INDEX "outbox_events_aggregate_aggregate_id_idx" ON "outbox_events"("aggregate", "aggregate_id");

CREATE OR REPLACE FUNCTION notify_outbox_event()
RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify('outbox', NEW.id::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_outbox_notify
  AFTER INSERT ON "outbox_events"
  FOR EACH ROW EXECUTE FUNCTION notify_outbox_event();

-- Idempotency keys (7-day TTL)
CREATE TABLE "idempotency_keys" (
  "user_id" UUID NOT NULL,
  "key" VARCHAR(128) NOT NULL,
  "request_hash" VARCHAR(64) NOT NULL,
  "response_status" INTEGER NOT NULL,
  "response_body" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("user_id", "key")
);
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- Master data & policies
CREATE TABLE "service_categories" (
  "id" UUID NOT NULL,
  "code" VARCHAR(60) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(400),
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "service_categories_code_key" ON "service_categories"("code");

CREATE TABLE "issue_types" (
  "id" UUID NOT NULL,
  "service_category_id" UUID NOT NULL,
  "code" VARCHAR(80) NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "default_priority" "priority_level" NOT NULL DEFAULT 'NORMAL',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "issue_types_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "issue_types_service_category_id_fkey" FOREIGN KEY ("service_category_id") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "issue_types_code_key" ON "issue_types"("code");
CREATE INDEX "issue_types_service_category_id_idx" ON "issue_types"("service_category_id");

CREATE TABLE "device_types" (
  "id" UUID NOT NULL,
  "code" VARCHAR(60) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "device_types_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "device_types_code_key" ON "device_types"("code");

CREATE TABLE "brands" (
  "id" UUID NOT NULL,
  "code" VARCHAR(60) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "brands_code_key" ON "brands"("code");

CREATE TABLE "sla_policies" (
  "id" UUID NOT NULL,
  "priority" "priority_level" NOT NULL,
  "assign_within_minutes" INTEGER NOT NULL,
  "reach_within_minutes" INTEGER NOT NULL,
  "complete_within_minutes" INTEGER NOT NULL,
  "reminder_after_minutes" INTEGER NOT NULL,
  "escalate_after_minutes" INTEGER NOT NULL,
  "calendar" "sla_calendar_type" NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sla_policies_priority_key" ON "sla_policies"("priority");

CREATE TABLE "dispatch_policies" (
  "id" UUID NOT NULL,
  "wave_no" INTEGER NOT NULL,
  "min_radius_km" INTEGER NOT NULL,
  "max_radius_km" INTEGER NOT NULL,
  "max_partners" INTEGER NOT NULL,
  "window_minutes" INTEGER NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dispatch_policies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "dispatch_policies_wave_no_key" ON "dispatch_policies"("wave_no");

CREATE TABLE "holiday_calendar" (
  "id" UUID NOT NULL,
  "date" DATE NOT NULL,
  "state_code" VARCHAR(10),
  "name" VARCHAR(150) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "holiday_calendar_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "holiday_calendar_date_state_code_key" ON "holiday_calendar"("date", "state_code");
CREATE INDEX "holiday_calendar_state_code_date_idx" ON "holiday_calendar"("state_code", "date");

CREATE TABLE "notification_templates" (
  "id" UUID NOT NULL,
  "code" VARCHAR(100) NOT NULL,
  "channel" VARCHAR(20) NOT NULL,
  "language" VARCHAR(5) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "dlt_template_id" VARCHAR(100),
  "subject" VARCHAR(200),
  "body" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "notification_templates_code_channel_language_version_key"
  ON "notification_templates"("code", "channel", "language", "version");

CREATE TABLE "app_settings" (
  "key" VARCHAR(100) NOT NULL,
  "value" JSONB NOT NULL,
  "description" VARCHAR(500),
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- PostGIS pincode reference table (geo schema)
CREATE TABLE "geo"."pincodes" (
  "pincode" CHAR(6) NOT NULL,
  "office_name" VARCHAR(150) NOT NULL,
  "district" VARCHAR(100) NOT NULL,
  "state" VARCHAR(100) NOT NULL,
  "state_code" VARCHAR(10) NOT NULL,
  "location" geography(Point, 4326) NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pincodes_pkey" PRIMARY KEY ("pincode", "office_name")
);
CREATE INDEX "geo_pincodes_location_gix" ON "geo"."pincodes" USING GIST ("location");
CREATE INDEX "geo_pincodes_state_district_idx" ON "geo"."pincodes"("state_code", "district");

CREATE TABLE "geo_staging"."pincodes" (
  "pincode" CHAR(6) NOT NULL,
  "office_name" VARCHAR(150) NOT NULL,
  "district" VARCHAR(100) NOT NULL,
  "state" VARCHAR(100) NOT NULL,
  "state_code" VARCHAR(10) NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "loaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =============================================================================
-- PostgreSQL Row-Level Security (ADR-011) on partner-scoped tables
-- app_rw respects RLS using current_setting('app.partner_id', true)::uuid
-- app_admin has BYPASSRLS for platform admin / background worker contexts
-- =============================================================================
ALTER TABLE "partners" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "partner_users" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "partners_tenant_isolation" ON "partners"
  USING (
    current_setting('app.partner_id', true) IS NOT NULL
    AND current_setting('app.partner_id', true) <> ''
    AND id = NULLIF(current_setting('app.partner_id', true), '')::uuid
  );

CREATE POLICY "partner_users_tenant_isolation" ON "partner_users"
  USING (
    current_setting('app.partner_id', true) IS NOT NULL
    AND current_setting('app.partner_id', true) <> ''
    AND partner_id = NULLIF(current_setting('app.partner_id', true), '')::uuid
  );

-- Grants for least-privilege runtime roles (safe even if run with limited owner)
DO $$
BEGIN
  GRANT USAGE ON SCHEMA public, geo TO app_rw, app_admin;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_rw, app_admin;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw, app_admin;
  GRANT SELECT ON ALL TABLES IN SCHEMA geo TO app_rw, app_admin;

  -- Enforce append-only on audit_logs at DB privilege level too
  REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM app_rw, app_admin;
EXCEPTION
  WHEN undefined_object OR insufficient_privilege THEN
    NULL;
END
$$;
