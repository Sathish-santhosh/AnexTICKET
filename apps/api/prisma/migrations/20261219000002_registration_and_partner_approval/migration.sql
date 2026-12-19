-- CreateEnum
CREATE TYPE "customer_account_type" AS ENUM ('INDIVIDUAL', 'BUSINESS');

-- CreateTable
CREATE TABLE "customer_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_type" "customer_account_type" NOT NULL DEFAULT 'INDIVIDUAL',
    "company_name" VARCHAR(200),
    "gstin" VARCHAR(20),
    "address_line" VARCHAR(300) NOT NULL,
    "city" VARCHAR(100) NOT NULL,
    "state" VARCHAR(100) NOT NULL,
    "pincode" VARCHAR(10) NOT NULL,
    "accepted_terms_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_profiles_user_id_key" ON "customer_profiles"("user_id");
CREATE INDEX "customer_profiles_pincode_idx" ON "customer_profiles"("pincode");

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable partners (additive nullable/defaulted columns)
ALTER TABLE "partners"
    ADD COLUMN "contact_email" VARCHAR(255),
    ADD COLUMN "contact_phone" VARCHAR(20),
    ADD COLUMN "address_line" VARCHAR(300),
    ADD COLUMN "city" VARCHAR(100),
    ADD COLUMN "state" VARCHAR(100),
    ADD COLUMN "pincode" VARCHAR(10),
    ADD COLUMN "service_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "team_size" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "rejection_reason" VARCHAR(500),
    ADD COLUMN "approved_by_user_id" UUID,
    ADD COLUMN "approved_at" TIMESTAMPTZ(6),
    ADD COLUMN "accepted_terms_at" TIMESTAMPTZ(6);

CREATE INDEX "partners_pincode_idx" ON "partners"("pincode");

-- Grant least-privilege access matching Phase 1 DB roles (if roles exist)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "customer_profiles" TO app_rw;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "customer_profiles" TO app_admin;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analytics_ro') THEN
    GRANT SELECT ON TABLE "customer_profiles" TO analytics_ro;
  END IF;
END $$;
