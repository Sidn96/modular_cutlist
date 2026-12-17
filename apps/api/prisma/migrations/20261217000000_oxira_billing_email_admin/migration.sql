-- CreateEnum
CREATE TYPE "CheckoutStatus" AS ENUM ('created', 'verified', 'activated', 'superseded', 'failed');

-- CreateEnum
CREATE TYPE "WebhookStatus" AS ENUM ('received', 'processed', 'ignored', 'failed');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('logged', 'accepted', 'delivered', 'delayed', 'bounced', 'complained', 'failed');

-- AlterEnum
ALTER TYPE "ExportFormat" ADD VALUE 'layout_dxf';

-- AlterEnum
ALTER TYPE "PlanCode" ADD VALUE 'basic';

-- AlterEnum: keep existing rows; 'pending' (never written by the app) becomes 'created'.
ALTER TYPE "SubscriptionStatus" RENAME VALUE 'pending' TO 'created';
ALTER TYPE "SubscriptionStatus" ADD VALUE 'authenticated';
ALTER TYPE "SubscriptionStatus" ADD VALUE 'paused';
ALTER TYPE "SubscriptionStatus" ADD VALUE 'expired';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "platform_admin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suspended_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "suspended_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "payment_failed_at" TIMESTAMP(3),
ADD COLUMN     "scheduled_plan" "PlanCode";

-- AlterTable
ALTER TABLE "webhook_events" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "error" TEXT,
ADD COLUMN     "payload" JSONB,
ADD COLUMN     "processed_at" TIMESTAMP(3),
ADD COLUMN     "status" "WebhookStatus" NOT NULL DEFAULT 'received';

-- CreateTable
CREATE TABLE "billing_checkouts" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "plan" "PlanCode" NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_sub_id" TEXT NOT NULL,
    "status" "CheckoutStatus" NOT NULL DEFAULT 'created',
    "amount_paise" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verified_at" TIMESTAMP(3),

    CONSTRAINT "billing_checkouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_messages" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "to_address" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "status" "EmailStatus" NOT NULL,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_checkouts_provider_sub_id_key" ON "billing_checkouts"("provider_sub_id");

-- CreateIndex
CREATE INDEX "billing_checkouts_org_id_created_at_idx" ON "billing_checkouts"("org_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_messages_provider_message_id_key" ON "email_messages"("provider_message_id");

-- CreateIndex
CREATE INDEX "email_messages_user_id_template_created_at_idx" ON "email_messages"("user_id", "template", "created_at");

-- CreateIndex
CREATE INDEX "email_messages_created_at_idx" ON "email_messages"("created_at");

-- CreateIndex
CREATE INDEX "webhook_events_status_received_at_idx" ON "webhook_events"("status", "received_at");

-- AddForeignKey
ALTER TABLE "billing_checkouts" ADD CONSTRAINT "billing_checkouts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row-level security for the new tenant table.
ALTER TABLE billing_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_checkouts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON billing_checkouts USING (org_id = app_org() OR app_bypass()) WITH CHECK (org_id = app_org() OR app_bypass());

-- email_messages and webhook_events are operator tables (no org_id), reached only via withSystem.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'panelura_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON billing_checkouts, email_messages TO panelura_app;
  END IF;
END $$;
