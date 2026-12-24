-- Engineer onboarding: the system emails a temporary password; the engineer must set their own
-- password at first sign-in. The temporary password stops working after temp_password_expires_at.
ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "temp_password_expires_at" TIMESTAMPTZ(6);

ALTER TABLE "engineers" ADD COLUMN "onboarding_email_sent_at" TIMESTAMPTZ(6);
