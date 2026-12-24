-- Product lines change: CCTV, IAS (intrusion alarm), ACS (access control & time attendance),
-- AFAS (fire alarm) replace ROUTER, FIREWALL and OT_SHIELD.
-- Retired rows are deactivated, never deleted: old tickets, quotes and partner skills keep history.

-- 1. Device types know their product line
ALTER TABLE "device_types" ADD COLUMN "service_category_code" VARCHAR(60);
CREATE INDEX "device_types_service_category_code_idx" ON "device_types" ("service_category_code");

-- 2. Product lines
INSERT INTO "service_categories" ("id", "code", "name", "description", "sort_order", "is_active", "created_at", "updated_at")
VALUES
  (gen_random_uuid(), 'CCTV', 'CCTV & Surveillance', 'IP/HD cameras, DVR/NVR repair, storage replacement, new point installation', 1, true, now(), now()),
  (gen_random_uuid(), 'IAS', 'Intrusion Alarm System', 'Burglar alarm panels, PIR and door sensors, glass-break detectors, sirens and keypads', 2, true, now(), now()),
  (gen_random_uuid(), 'ACS', 'Access Control & Time Attendance', 'Biometric and card readers, door controllers, EM locks, boom barriers and attendance terminals', 3, true, now(), now()),
  (gen_random_uuid(), 'AFAS', 'Fire Alarm System', 'Fire alarm panels, smoke and heat detectors, manual call points, hooters and loop wiring', 4, true, now(), now())
ON CONFLICT ("code") DO UPDATE
  SET "name" = EXCLUDED."name",
      "description" = EXCLUDED."description",
      "sort_order" = EXCLUDED."sort_order",
      "is_active" = true,
      "updated_at" = now();

UPDATE "service_categories"
   SET "is_active" = false,
       "sort_order" = 90 + "sort_order",
       "updated_at" = now()
 WHERE "code" IN ('ROUTER', 'FIREWALL', 'OT_SHIELD') AND "is_active" = true;

-- 3. Issue types for the new lines
INSERT INTO "issue_types" ("id", "service_category_id", "code", "name", "default_priority", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), sc."id", v.code, v.name, v.priority::"priority_level", true, now(), now()
  FROM (VALUES
    ('IAS', 'IAS_PANEL_DOWN', 'Alarm panel offline / not arming', 'CRITICAL'),
    ('IAS', 'IAS_SIREN_FAULT', 'Siren / hooter not working', 'HIGH'),
    ('IAS', 'IAS_FALSE_ALARM', 'Frequent false alarms', 'HIGH'),
    ('IAS', 'IAS_SENSOR_FAULT', 'PIR / door contact / glass-break sensor fault', 'NORMAL'),
    ('IAS', 'IAS_NEW_INSTALL', 'New zone / sensor installation', 'LOW'),
    ('ACS', 'ACS_DOOR_LOCKED_OUT', 'Door not opening / users locked out', 'CRITICAL'),
    ('ACS', 'ACS_READER_FAULT', 'Biometric / card reader not responding', 'HIGH'),
    ('ACS', 'ACS_LOCK_FAULT', 'EM lock / door controller fault', 'HIGH'),
    ('ACS', 'ACS_ATTENDANCE_SYNC', 'Attendance data not syncing', 'NORMAL'),
    ('ACS', 'ACS_USER_ENROLMENT', 'User enrolment / access rights update', 'LOW'),
    ('AFAS', 'AFAS_PANEL_FAULT', 'Fire alarm panel fault / trouble signal', 'CRITICAL'),
    ('AFAS', 'AFAS_DETECTOR_FAULT', 'Smoke / heat detector fault', 'HIGH'),
    ('AFAS', 'AFAS_FALSE_ALARM', 'False fire alarm', 'HIGH'),
    ('AFAS', 'AFAS_HOOTER_MCP', 'Hooter / manual call point not working', 'HIGH'),
    ('AFAS', 'AFAS_PREVENTIVE_CHECK', 'Preventive maintenance / fire safety check', 'LOW')
  ) AS v(category, code, name, priority)
  JOIN "service_categories" sc ON sc."code" = v.category
ON CONFLICT ("code") DO NOTHING;

UPDATE "issue_types" it
   SET "is_active" = false, "updated_at" = now()
  FROM "service_categories" sc
 WHERE it."service_category_id" = sc."id"
   AND sc."code" IN ('ROUTER', 'FIREWALL', 'OT_SHIELD')
   AND it."is_active" = true;

-- 4. Starter rate card (paise). The business team confirms real prices in Admin > Settings.
INSERT INTO "rate_card_items" ("id", "service_category_id", "code", "name", "description", "unit", "price_paise", "sort_order", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), sc."id", v.code, v.name, v.description, v.unit::"rate_card_unit", v.price, v.sort, true, now(), now()
  FROM (VALUES
    ('IAS', 'IAS_VISIT', 'Site visit and diagnosis', 'Engineer visit, alarm panel and zone health check', 'VISIT', 49900, 1),
    ('IAS', 'IAS_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 39900, 2),
    ('IAS', 'IAS_SENSOR_POINT', 'New sensor point', 'Mounting, wiring and zone programming (sensor extra)', 'ITEM', 69900, 3),
    ('ACS', 'ACS_VISIT', 'Site visit and diagnosis', 'Engineer visit, reader, lock and controller check', 'VISIT', 59900, 1),
    ('ACS', 'ACS_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 49900, 2),
    ('ACS', 'ACS_DOOR_SETUP', 'New door setup', 'Reader, lock and exit switch install with controller wiring (hardware extra)', 'ITEM', 149900, 3),
    ('AFAS', 'AFAS_VISIT', 'Site visit and diagnosis', 'Engineer visit, fire panel and loop health check', 'VISIT', 59900, 1),
    ('AFAS', 'AFAS_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 49900, 2),
    ('AFAS', 'AFAS_DETECTOR_POINT', 'New detector point', 'Mounting, loop wiring and panel programming (detector extra)', 'ITEM', 79900, 3)
  ) AS v(category, code, name, description, unit, price, sort)
  JOIN "service_categories" sc ON sc."code" = v.category
ON CONFLICT ("code") DO NOTHING;

UPDATE "rate_card_items" rc
   SET "is_active" = false, "updated_at" = now()
  FROM "service_categories" sc
 WHERE rc."service_category_id" = sc."id"
   AND sc."code" IN ('ROUTER', 'FIREWALL', 'OT_SHIELD')
   AND rc."is_active" = true;

-- 5. Device types per product line (customers pick these for their products)
INSERT INTO "device_types" ("id", "code", "name", "service_category_code", "is_active", "created_at")
VALUES
  (gen_random_uuid(), 'CAMERA_IP', 'IP / Dome / Bullet Camera', 'CCTV', true, now()),
  (gen_random_uuid(), 'CAMERA_PTZ', 'PTZ Camera', 'CCTV', true, now()),
  (gen_random_uuid(), 'DVR_NVR', 'DVR / NVR Recorder', 'CCTV', true, now()),
  (gen_random_uuid(), 'IAS_CONTROL_PANEL', 'Intrusion Alarm Control Panel', 'IAS', true, now()),
  (gen_random_uuid(), 'IAS_KEYPAD', 'Alarm Keypad', 'IAS', true, now()),
  (gen_random_uuid(), 'IAS_MOTION_SENSOR', 'PIR / Motion Sensor', 'IAS', true, now()),
  (gen_random_uuid(), 'IAS_DOOR_CONTACT', 'Magnetic Door / Window Contact', 'IAS', true, now()),
  (gen_random_uuid(), 'IAS_GLASS_BREAK', 'Glass-break Detector', 'IAS', true, now()),
  (gen_random_uuid(), 'IAS_SIREN', 'Siren / Strobe', 'IAS', true, now()),
  (gen_random_uuid(), 'ACS_BIOMETRIC', 'Biometric / Face Reader', 'ACS', true, now()),
  (gen_random_uuid(), 'ACS_CARD_READER', 'RFID / Card Reader', 'ACS', true, now()),
  (gen_random_uuid(), 'ACS_CONTROLLER', 'Door Access Controller', 'ACS', true, now()),
  (gen_random_uuid(), 'ACS_EM_LOCK', 'EM Lock / Electric Strike', 'ACS', true, now()),
  (gen_random_uuid(), 'ACS_TA_TERMINAL', 'Time Attendance Terminal', 'ACS', true, now()),
  (gen_random_uuid(), 'ACS_BARRIER', 'Boom Barrier / Turnstile', 'ACS', true, now()),
  (gen_random_uuid(), 'AFAS_CONTROL_PANEL', 'Fire Alarm Control Panel', 'AFAS', true, now()),
  (gen_random_uuid(), 'AFAS_SMOKE_DETECTOR', 'Smoke Detector', 'AFAS', true, now()),
  (gen_random_uuid(), 'AFAS_HEAT_DETECTOR', 'Heat Detector', 'AFAS', true, now()),
  (gen_random_uuid(), 'AFAS_MCP', 'Manual Call Point', 'AFAS', true, now()),
  (gen_random_uuid(), 'AFAS_HOOTER', 'Hooter / Sounder Strobe', 'AFAS', true, now()),
  (gen_random_uuid(), 'AFAS_RESPONSE_INDICATOR', 'Response Indicator', 'AFAS', true, now()),
  (gen_random_uuid(), 'SMPS_UPS', 'Power Supply (SMPS / UPS)', NULL, true, now()),
  (gen_random_uuid(), 'CABLING', 'Structured Cabling & Fiber', NULL, true, now())
ON CONFLICT ("code") DO UPDATE
  SET "name" = EXCLUDED."name",
      "service_category_code" = EXCLUDED."service_category_code",
      "is_active" = true;

UPDATE "device_types"
   SET "is_active" = false
 WHERE "code" IN ('ROUTER', 'SWITCH_MANAGED', 'WIFI_AP', 'FIREWALL_NGFW', 'OT_SHIELD_GATEWAY', 'OT_SENSOR');

-- 6. Brands
INSERT INTO "brands" ("id", "code", "name", "is_active", "created_at")
VALUES
  (gen_random_uuid(), 'HONEYWELL', 'Honeywell', true, now()),
  (gen_random_uuid(), 'BOSCH', 'Bosch', true, now()),
  (gen_random_uuid(), 'SIEMENS', 'Siemens', true, now()),
  (gen_random_uuid(), 'NOTIFIER', 'Notifier', true, now()),
  (gen_random_uuid(), 'RAVEL', 'Ravel', true, now()),
  (gen_random_uuid(), 'DSC', 'DSC', true, now()),
  (gen_random_uuid(), 'TEXECOM', 'Texecom', true, now()),
  (gen_random_uuid(), 'ZKTECO', 'ZKTeco', true, now()),
  (gen_random_uuid(), 'ESSL', 'eSSL', true, now()),
  (gen_random_uuid(), 'MATRIX', 'Matrix', true, now())
ON CONFLICT ("code") DO NOTHING;

UPDATE "brands"
   SET "is_active" = false
 WHERE "code" IN ('OT_SHIELD', 'CISCO', 'FORTINET', 'MIKROTIK');

-- 7. Partners can no longer be allocated work on retired lines
UPDATE "partner_services"
   SET "is_active" = false, "updated_at" = now()
 WHERE "service_category_code" IN ('ROUTER', 'FIREWALL', 'OT_SHIELD') AND "is_active" = true;
