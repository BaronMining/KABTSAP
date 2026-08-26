/* ============================================================
   1) DATABASE MIGRATION
   Put these lines inside initDb(), AFTER the CREATE TABLE block.
   ============================================================ */

await query(`
  ALTER TABLE conversations
    ADD COLUMN IF NOT EXISTS channel VARCHAR(20) NOT NULL DEFAULT 'kabtsap',
    ADD COLUMN IF NOT EXISTS external_phone VARCHAR(32),
    ADD COLUMN IF NOT EXISTS external_wa_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS external_name VARCHAR(100);

  ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS external_message_id TEXT,
    ADD COLUMN IF NOT EXISTS external_status VARCHAR(20);

  CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_conversation_owner_phone
    ON conversations(created_by, external_phone)
    WHERE channel='whatsapp' AND external_phone IS NOT NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_external_message_id
    ON messages(external_message_id)
    WHERE external_message_id IS NOT NULL;
`);
