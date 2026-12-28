-- Admin-managed partner tiers and service range options.
--
-- 1. partner_tier_code (enum A/B/C) becomes a plain code column so admins can add tiers
--    from Settings. Existing values are kept as-is.
ALTER TABLE "partners" ALTER COLUMN "tier" DROP DEFAULT;
ALTER TABLE "partners" ALTER COLUMN "tier" TYPE VARCHAR(20) USING "tier"::text;
ALTER TABLE "partners" ALTER COLUMN "tier" SET DEFAULT 'C';
ALTER TABLE "partner_tiers" ALTER COLUMN "code" TYPE VARCHAR(20) USING "code"::text;
ALTER TABLE "partner_certificates" ALTER COLUMN "tier" TYPE VARCHAR(20) USING "tier"::text;
DROP TYPE "partner_tier_code";

ALTER TABLE "partner_tiers"
  ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true;

UPDATE "partner_tiers" SET "sort_order" = CASE "code" WHEN 'A' THEN 1 WHEN 'B' THEN 2 WHEN 'C' THEN 3 ELSE 9 END;

-- 2. Service range options (km) a partner can cover from its base. Admins add or remove
--    values in Settings; a value any partner uses cannot be removed.
INSERT INTO "app_settings" ("key", "value", "description", "version", "updated_at") VALUES
  ('service_ranges', '{"optionsKm":[10,25,50]}',
   'Service range options (km) partners can pick; also the allocation distance rings', 1, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
