-- Encrypted columns (email_messages.to_address, invites.email, webhook_events.payload) keep their
-- types: the application stores ciphertext in them. Lookups by recipient use a blind index.
ALTER TABLE "email_messages" ADD COLUMN "to_address_hash" TEXT;
CREATE INDEX "email_messages_to_address_hash_idx" ON "email_messages"("to_address_hash");
