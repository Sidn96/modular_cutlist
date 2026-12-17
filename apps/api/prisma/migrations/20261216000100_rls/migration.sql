-- Row-level security for every tenant-owned table.
-- The API sets app.org_id per transaction (SET LOCAL via set_config(..., true)).
-- app.bypass_rls is set only by the small number of system code paths that must
-- cross tenants (login org lookup, registration, payment webhooks).

CREATE OR REPLACE FUNCTION app_org() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.org_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_bypass() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.bypass_rls', true), '') = 'on'
$$;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON organizations USING (id = app_org() OR app_bypass()) WITH CHECK (id = app_org() OR app_bypass());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'memberships','invites','materials','projects','project_revisions','share_links','exports',
    'stock_items','inventory_txns','offcuts','offcut_reservations','subscriptions','invoices','audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant ON %I USING (org_id = app_org() OR app_bypass()) WITH CHECK (org_id = app_org() OR app_bypass())', t);
  END LOOP;
END $$;

-- Grants for the runtime role (created outside migrations; see docs/deployment/DEPLOYMENT.md).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'panelura_app') THEN
    GRANT USAGE ON SCHEMA public TO panelura_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO panelura_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO panelura_app;
    -- Ledgers are append-only for the application.
    REVOKE UPDATE, DELETE ON audit_logs, inventory_txns FROM panelura_app;
    REVOKE ALL ON _prisma_migrations FROM panelura_app;
  END IF;
END $$;
