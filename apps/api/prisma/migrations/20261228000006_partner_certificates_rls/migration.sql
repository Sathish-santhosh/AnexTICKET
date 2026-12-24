-- Partner-scoped table: same tenant isolation policy as the other partner tables
ALTER TABLE "partner_certificates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "partner_certificates_tenant_isolation" ON "partner_certificates"
  USING (
    current_setting('app.partner_id', true) IS NOT NULL
    AND current_setting('app.partner_id', true) <> ''
    AND partner_id = NULLIF(current_setting('app.partner_id', true), '')::uuid
  );

-- Least-privilege runtime role grants (certificates are issued by the API, never edited by a partner)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    GRANT SELECT ON TABLE "partner_certificates" TO app_rw;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_admin') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "partner_certificates" TO app_admin;
  END IF;
END $$;
