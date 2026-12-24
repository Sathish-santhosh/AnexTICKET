-- Engineer KYC captured by the partner on the "Add engineer" page.
-- Aadhaar and bank account numbers are stored only as AES-256-GCM ciphertext (app-side,
-- DATA_ENCRYPTION_KEY) plus last 4 digits; aadhaar_hash (HMAC) blocks one Aadhaar on two engineers.

ALTER TYPE "engineer_document_type" ADD VALUE IF NOT EXISTS 'DRIVING_LICENCE';
ALTER TYPE "engineer_document_type" ADD VALUE IF NOT EXISTS 'BANK_PROOF';

ALTER TABLE "engineers"
  ADD COLUMN "date_of_birth" DATE,
  ADD COLUMN "gender" VARCHAR(10),
  ADD COLUMN "qualification" VARCHAR(120),
  ADD COLUMN "experience_years" SMALLINT,
  ADD COLUMN "address_line" VARCHAR(300),
  ADD COLUMN "city" VARCHAR(100),
  ADD COLUMN "state" VARCHAR(100),
  ADD COLUMN "pincode" VARCHAR(10),
  ADD COLUMN "emergency_contact_name" VARCHAR(120),
  ADD COLUMN "emergency_contact_phone" VARCHAR(20),
  ADD COLUMN "aadhaar_enc" TEXT,
  ADD COLUMN "aadhaar_hash" VARCHAR(64),
  ADD COLUMN "aadhaar_consent_at" TIMESTAMPTZ(6),
  ADD COLUMN "driving_licence_no" VARCHAR(20),
  ADD COLUMN "driving_licence_expiry" DATE,
  ADD COLUMN "bank_account_holder" VARCHAR(150),
  ADD COLUMN "bank_name" VARCHAR(120),
  ADD COLUMN "bank_account_enc" TEXT,
  ADD COLUMN "bank_account_last4" VARCHAR(4),
  ADD COLUMN "bank_ifsc" VARCHAR(11);

ALTER TABLE "engineers"
  ADD CONSTRAINT "engineers_gender_check" CHECK ("gender" IS NULL OR "gender" IN ('MALE', 'FEMALE', 'OTHER')),
  ADD CONSTRAINT "engineers_experience_years_check" CHECK ("experience_years" IS NULL OR "experience_years" BETWEEN 0 AND 50);

CREATE UNIQUE INDEX "engineers_aadhaar_hash_key" ON "engineers"("aadhaar_hash");
