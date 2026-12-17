-- Operator action log (append-only for the application role).
CREATE TABLE "admin_actions" (
    "id" BIGSERIAL NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_actions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "admin_actions_created_at_idx" ON "admin_actions"("created_at");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'panelura_app') THEN
    GRANT SELECT, INSERT ON admin_actions TO panelura_app;
    GRANT USAGE, SELECT ON SEQUENCE admin_actions_id_seq TO panelura_app;
  END IF;
END $$;
