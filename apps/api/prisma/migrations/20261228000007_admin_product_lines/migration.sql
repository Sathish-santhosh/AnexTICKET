-- Admin-managed product lines.
-- service_categories already holds one row per product line (CCTV, IAS, ACS, AFAS).
-- Admins can now add, rename, deactivate or delete lines from Settings → Products;
-- a line that any partner, engineer, device, issue, rate card or request uses can only
-- be deactivated, never deleted (checked in ProductLinesService).

ALTER TABLE "service_categories" ADD COLUMN "short_name" VARCHAR(40);

UPDATE "service_categories"
SET "short_name" = CASE "code"
  WHEN 'CCTV' THEN 'CCTV'
  WHEN 'IAS'  THEN 'Intrusion Alarm (IAS)'
  WHEN 'ACS'  THEN 'Access Control (ACS)'
  WHEN 'AFAS' THEN 'Fire Alarm (AFAS)'
  ELSE NULL
END;
