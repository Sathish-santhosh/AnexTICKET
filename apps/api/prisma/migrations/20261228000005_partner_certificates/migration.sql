-- Authorized Service Partner certificate issued when a partner is approved.
CREATE TABLE "partner_certificates" (
    "id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "certificate_no" VARCHAR(40) NOT NULL,
    "verify_token" VARCHAR(64) NOT NULL,
    "legal_name" VARCHAR(200) NOT NULL,
    "trade_name" VARCHAR(200),
    "gstin" VARCHAR(20),
    "city" VARCHAR(100),
    "state" VARCHAR(100),
    "service_categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tier" "partner_tier_code" NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL,
    "valid_until" TIMESTAMPTZ(6) NOT NULL,
    "bucket" VARCHAR(120) NOT NULL,
    "s3_key" VARCHAR(400) NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "signed" BOOLEAN NOT NULL DEFAULT false,
    "signer_name" VARCHAR(300),
    "issued_by_user_id" UUID,
    "superseded_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_certificates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "partner_certificates_certificate_no_key" ON "partner_certificates"("certificate_no");
CREATE UNIQUE INDEX "partner_certificates_verify_token_key" ON "partner_certificates"("verify_token");
CREATE UNIQUE INDEX "partner_certificates_s3_key_key" ON "partner_certificates"("s3_key");
CREATE INDEX "partner_certificates_partner_id_issued_at_idx" ON "partner_certificates"("partner_id", "issued_at");

ALTER TABLE "partner_certificates" ADD CONSTRAINT "partner_certificates_partner_id_fkey"
    FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
