-- Older local seeds created CCTV device types with different codes. Tag them with their
-- product line so the customer product form can group them; SMPS duplicates SMPS_UPS.
UPDATE "device_types"
   SET "service_category_code" = 'CCTV'
 WHERE "code" IN ('CAMERA_BULLET', 'CAMERA_DOME', 'DVR', 'NVR', 'POE_SWITCH')
   AND "service_category_code" IS NULL;

UPDATE "device_types"
   SET "is_active" = false
 WHERE "code" = 'SMPS'
   AND EXISTS (SELECT 1 FROM "device_types" WHERE "code" = 'SMPS_UPS' AND "is_active" = true);
