-- =============================================================================
-- Phase 3: customer sites, site contacts, devices, rate card, tickets,
-- ticket timeline, ticket photos and notification deliveries
-- =============================================================================

-- CreateEnum
CREATE TYPE "ticket_status" AS ENUM ('CREATED', 'ADMIN_TRIAGE', 'ALLOCATED', 'ENGINEER_ASSIGNED', 'ON_THE_WAY', 'REACHED', 'IN_PROGRESS', 'ON_HOLD', 'PENDING_CONFIRMATION', 'COMPLETED', 'CLOSED', 'CANCELLED', 'REOPENED');

-- CreateEnum
CREATE TYPE "preferred_slot" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING', 'ANYTIME');

-- CreateEnum
CREATE TYPE "ticket_attachment_stage" AS ENUM ('ISSUE', 'BEFORE', 'AFTER', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "rate_card_unit" AS ENUM ('VISIT', 'HOUR', 'ITEM');

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('SMS', 'EMAIL', 'PUSH');

-- CreateEnum
CREATE TYPE "notification_delivery_status" AS ENUM ('SENT', 'SKIPPED', 'FAILED');

-- CreateTable
CREATE TABLE "customer_sites" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "address_line" VARCHAR(300) NOT NULL,
    "landmark" VARCHAR(150),
    "city" VARCHAR(100) NOT NULL,
    "district" VARCHAR(100),
    "state" VARCHAR(100) NOT NULL,
    "pincode" CHAR(6) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_sites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_contacts" (
    "id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "designation" VARCHAR(80),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "site_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_devices" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "device_type_id" UUID NOT NULL,
    "brand_id" UUID,
    "model" VARCHAR(120),
    "serial_no" VARCHAR(120),
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "install_date" DATE,
    "warranty_till" DATE,
    "notes" VARCHAR(300),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_card_items" (
    "id" UUID NOT NULL,
    "service_category_id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(400),
    "unit" "rate_card_unit" NOT NULL DEFAULT 'VISIT',
    "price_paise" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "rate_card_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tickets" (
    "id" UUID NOT NULL,
    "ticket_no" VARCHAR(20) NOT NULL,
    "customer_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "device_id" UUID,
    "service_category_id" UUID NOT NULL,
    "issue_type_id" UUID NOT NULL,
    "priority" "priority_level" NOT NULL,
    "priority_answers" JSONB NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "preferred_date" DATE NOT NULL,
    "preferred_slot" "preferred_slot" NOT NULL DEFAULT 'ANYTIME',
    "pincode" CHAR(6) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "status" "ticket_status" NOT NULL DEFAULT 'CREATED',
    "partner_id" UUID,
    "engineer_id" UUID,
    "rate_card_snapshot" JSONB NOT NULL,
    "rate_card_accepted_at" TIMESTAMPTZ(6) NOT NULL,
    "cancel_reason" VARCHAR(500),
    "last_action_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "cancelled_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_events" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "from_status" "ticket_status",
    "to_status" "ticket_status",
    "event_type" VARCHAR(60) NOT NULL,
    "actor_user_id" UUID,
    "actor_type" VARCHAR(20) NOT NULL,
    "note" VARCHAR(1000),
    "visible_to_customer" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_attachments" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "stage" "ticket_attachment_stage" NOT NULL DEFAULT 'ISSUE',
    "bucket" VARCHAR(120) NOT NULL,
    "s3_key" VARCHAR(400) NOT NULL,
    "original_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER,
    "sha256" VARCHAR(64),
    "scan_status" "document_scan_status" NOT NULL DEFAULT 'PENDING',
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(6),

    CONSTRAINT "ticket_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "outbox_event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "template_code" VARCHAR(100) NOT NULL,
    "recipient_masked" VARCHAR(120),
    "status" "notification_delivery_status" NOT NULL,
    "provider_message_id" VARCHAR(200),
    "error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_sites_customer_id_is_active_idx" ON "customer_sites"("customer_id", "is_active");

-- CreateIndex
CREATE INDEX "customer_sites_pincode_idx" ON "customer_sites"("pincode");

-- CreateIndex
CREATE INDEX "site_contacts_site_id_idx" ON "site_contacts"("site_id");

-- CreateIndex
CREATE INDEX "customer_devices_customer_id_is_active_idx" ON "customer_devices"("customer_id", "is_active");

-- CreateIndex
CREATE INDEX "customer_devices_site_id_idx" ON "customer_devices"("site_id");

-- CreateIndex
CREATE UNIQUE INDEX "rate_card_items_code_key" ON "rate_card_items"("code");

-- CreateIndex
CREATE INDEX "rate_card_items_service_category_id_is_active_idx" ON "rate_card_items"("service_category_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_ticket_no_key" ON "tickets"("ticket_no");

-- CreateIndex
CREATE INDEX "tickets_customer_id_created_at_idx" ON "tickets"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "tickets_status_priority_created_at_idx" ON "tickets"("status", "priority", "created_at");

-- CreateIndex
CREATE INDEX "tickets_partner_id_status_idx" ON "tickets"("partner_id", "status");

-- CreateIndex
CREATE INDEX "tickets_pincode_idx" ON "tickets"("pincode");

-- CreateIndex
CREATE INDEX "ticket_events_ticket_id_created_at_idx" ON "ticket_events"("ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "ticket_attachments_ticket_id_stage_idx" ON "ticket_attachments"("ticket_id", "stage");

-- CreateIndex
CREATE INDEX "notification_deliveries_user_id_created_at_idx" ON "notification_deliveries"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_outbox_event_id_user_id_channel_key" ON "notification_deliveries"("outbox_event_id", "user_id", "channel");

-- AddForeignKey
ALTER TABLE "customer_sites" ADD CONSTRAINT "customer_sites_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_contacts" ADD CONSTRAINT "site_contacts_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "customer_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "customer_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_device_type_id_fkey" FOREIGN KEY ("device_type_id") REFERENCES "device_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_card_items" ADD CONSTRAINT "rate_card_items_service_category_id_fkey" FOREIGN KEY ("service_category_id") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "customer_sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "customer_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_service_category_id_fkey" FOREIGN KEY ("service_category_id") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_issue_type_id_fkey" FOREIGN KEY ("issue_type_id") REFERENCES "issue_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "engineers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_attachments" ADD CONSTRAINT "ticket_attachments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- PostGIS points kept in step with latitude/longitude (not mapped in Prisma)
-- -----------------------------------------------------------------------------
ALTER TABLE "customer_sites" ADD COLUMN "location" geography(Point, 4326);
ALTER TABLE "tickets" ADD COLUMN "location" geography(Point, 4326);
CREATE INDEX "customer_sites_location_gix" ON "customer_sites" USING GIST ("location");
CREATE INDEX "tickets_location_gix" ON "tickets" USING GIST ("location");

CREATE OR REPLACE FUNCTION compute_point_location()
RETURNS TRIGGER AS $$
BEGIN
  NEW.location := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326)::geography;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_customer_sites_location
  BEFORE INSERT OR UPDATE OF latitude, longitude ON "customer_sites"
  FOR EACH ROW EXECUTE FUNCTION compute_point_location();
CREATE TRIGGER trg_tickets_location
  BEFORE INSERT OR UPDATE OF latitude, longitude ON "tickets"
  FOR EACH ROW EXECUTE FUNCTION compute_point_location();

-- Coordinates must be inside India's bounding box
ALTER TABLE "customer_sites" ADD CONSTRAINT "customer_sites_india_bbox_chk"
  CHECK (latitude BETWEEN 6 AND 37.5 AND longitude BETWEEN 68 AND 97.5);
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_india_bbox_chk"
  CHECK (latitude BETWEEN 6 AND 37.5 AND longitude BETWEEN 68 AND 97.5);
ALTER TABLE "rate_card_items" ADD CONSTRAINT "rate_card_items_price_chk" CHECK (price_paise >= 0);
ALTER TABLE "customer_devices" ADD CONSTRAINT "customer_devices_quantity_chk" CHECK (quantity BETWEEN 1 AND 500);

-- At most one default site per customer
CREATE UNIQUE INDEX "customer_sites_one_default_idx" ON "customer_sites" ("customer_id") WHERE is_default AND is_active;

-- Human-readable ticket numbers: AS-<year>-<6 digits>
CREATE SEQUENCE "ticket_no_seq" START 1;

-- Ticket timeline is append-only. DELETE is allowed only inside a transaction
-- that sets app.allow_ticket_purge = 'on' (data-retention jobs and test cleanup).
CREATE OR REPLACE FUNCTION forbid_ticket_event_change()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.allow_ticket_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'ticket_events is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ticket_events_append_only
  BEFORE UPDATE OR DELETE ON "ticket_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_ticket_event_change();
