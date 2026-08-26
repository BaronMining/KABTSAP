/* ============================================================
   KABTSAP — WHATSAPP BRIDGE PATCH
   Add this block AFTER conversationForUser() and BEFORE /health.
   Node 20+ has built-in fetch, so no new npm package is needed.
   ============================================================ */

const WA_API_VERSION = process.env.WHATSAPP_API_VERSION || "v25.0";
const WA_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || "";
const WA_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
const WA_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || "";
const WA_OWNER_USERNAME = process.env.WHATSAPP_OWNER_USERNAME || "";
const WA_DEFAULT_COUNTRY = String(process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || "256");

function whatsappConfigured() {
  return !!(WA_ACCESS_TOKEN && WA_PHONE_NUMBER_ID && WA_VERIFY_TOKEN);
}

function normalizeWhatsAppPhone(input) {
  let s = String(input || "").trim().replace(/[^\d+]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("00")) s = s.slice(2);
  if (s.startsWith("0")) s = WA_DEFAULT_COUNTRY + s.slice(1);
  if (!/^\d{8,15}$/.test(s)) return null;
  return s;
}

async function sendWhatsAppText(to, body) {
  if (!WA_ACCESS_TOKEN || !WA_PHONE_NUMBER_ID) {
    throw new Error("WhatsApp Cloud API is not configured on Render.");
  }

  const url = `https://graph.facebook.com/${WA_API_VERSION}/${WA_PHONE_NUMBER_ID}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WA_ACCESS_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body }
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("WhatsApp send error:", data);
    throw new Error(data?.error?.message || `WhatsApp API error (${response.status})`);
  }
  return data;
}

async function ensureWhatsAppConversation(ownerId, phone, displayName = "") {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) throw new Error("Enter a valid phone number, preferably with country code.");

  const existing = await query(`
    SELECT id
    FROM conversations
    WHERE kind='direct'
      AND channel='whatsapp'
      AND created_by=$1
      AND (external_wa_id=$2 OR external_phone=$2)
    LIMIT 1
  `, [ownerId, normalized]);

  if (existing.rowCount) {
    await query(`
      UPDATE conversations
      SET external_phone=$1,
          external_wa_id=COALESCE(external_wa_id,$1),
          external_name=COALESCE(NULLIF($2,''),external_name)
      WHERE id=$3
    `, [normalized, displayName.trim(), existing.rows[0].id]);
    return existing.rows[0].id;
  }

  const c = await query(`
    INSERT INTO conversations(
      kind, created_by, channel, external_phone, external_wa_id, external_name
    )
    VALUES('direct',$1,'whatsapp',$2,$2,$3)
    RETURNING id
  `, [ownerId, normalized, displayName.trim() || normalized]);

  await query(`
    INSERT INTO conversation_members(conversation_id,user_id,role)
    VALUES($1,$2,'member')
    ON CONFLICT DO NOTHING
  `, [c.rows[0].id, ownerId]);

  return c.rows[0].id;
}

/* WhatsApp webhook verification */
app.get("/api/whatsapp/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token && token === WA_VERIFY_TOKEN) {
    return res.status(200).send(String(challenge));
  }
  return res.sendStatus(403);
});

/* WhatsApp inbound messages + status webhooks */
app.post("/api/whatsapp/webhook", async (req, res) => {
  try {
    const payload = req.body || {};
    if (payload.object !== "whatsapp_business_account") return res.sendStatus(404);

    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};

        /* Message delivery/read/failure status updates */
        for (const status of value.statuses || []) {
          await query(`
            UPDATE messages
            SET external_status=$1
            WHERE external_message_id=$2
          `, [status.status, status.id]);

          const found = await query(`
            SELECT conversation_id
            FROM messages
            WHERE external_message_id=$1
            LIMIT 1
          `, [status.id]);

          if (found.rowCount) {
            io.to(`conversation:${found.rows[0].conversation_id}`)
              .emit("whatsapp:status", {
                messageId: status.id,
                status: status.status
              });
          }
        }

        /* Incoming WhatsApp messages */
        for (const message of value.messages || []) {
          const from = normalizeWhatsAppPhone(message.from);
          if (!from) continue;

          const duplicate = await query(
            "SELECT id FROM messages WHERE external_message_id=$1 LIMIT 1",
            [message.id]
          );
          if (duplicate.rowCount) continue;

          const contact = (value.contacts || []).find(
            c => String(c.wa_id || "") === String(message.from || "")
          );
          const displayName =
            contact?.profile?.name ||
            contact?.profile?.display_name ||
            from;

          let conv = await query(`
            SELECT id,created_by
            FROM conversations
            WHERE channel='whatsapp'
              AND (external_wa_id=$1 OR external_phone=$1)
            ORDER BY id DESC
            LIMIT 1
          `, [from]);

          let conversationId;
          let ownerId;

          if (conv.rowCount) {
            conversationId = conv.rows[0].id;
            ownerId = conv.rows[0].created_by;
            await query(`
              UPDATE conversations
              SET external_name=$1, external_wa_id=$2
              WHERE id=$3
            `, [displayName, from, conversationId]);
          } else {
            if (!WA_OWNER_USERNAME) {
              console.error("No WHATSAPP_OWNER_USERNAME configured.");
              continue;
            }

            const owner = await query(
              "SELECT id FROM users WHERE lower(username)=lower($1) LIMIT 1",
              [WA_OWNER_USERNAME]
            );
            if (!owner.rowCount) {
              console.error(`WhatsApp owner @${WA_OWNER_USERNAME} does not exist.`);
              continue;
            }

            ownerId = owner.rows[0].id;
            conversationId = await ensureWhatsAppConversation(ownerId, from, displayName);
          }

          let body = "";
          if (message.type === "text") body = String(message.text?.body || "");
          else if (message.type === "image") body = "📷 Image received from WhatsApp";
          else if (message.type === "audio") body = "🎤 Voice message received from WhatsApp";
          else if (message.type === "video") body = "🎥 Video received from WhatsApp";
          else if (message.type === "document") body = "📄 Document received from WhatsApp";
          else if (message.type === "sticker") body = "🖼️ Sticker received from WhatsApp";
          else if (message.type === "location") body = "📍 Location received from WhatsApp";
          else body = `WhatsApp ${message.type || "message"} received`;

          if (!body.trim()) continue;

          const inserted = await query(`
            INSERT INTO messages(
              conversation_id,sender_id,body,message_type,external_message_id,external_status
            )
            VALUES($1,NULL,$2,'whatsapp',$3,'delivered')
            RETURNING *
          `, [conversationId, body, message.id]);

          const full = (await query(`
            SELECT m.*,
              NULL::text AS sender_name,
              NULL::text AS sender_username,
              NULL::text AS sender_avatar
            FROM messages m
            WHERE m.id=$1
          `, [inserted.rows[0].id])).rows[0];

          io.to(`user:${ownerId}`).emit("message:new", full);
          io.to(`conversation:${conversationId}`).emit("message:new", full);

          /* Mark inbound message as read when possible */
          if (WA_ACCESS_TOKEN && WA_PHONE_NUMBER_ID) {
            try {
              await fetch(
                `https://graph.facebook.com/${WA_API_VERSION}/${WA_PHONE_NUMBER_ID}/messages`,
                {
                  method: "POST",
                  headers: {
                    Authorization: `Bearer ${WA_ACCESS_TOKEN}`,
                    "Content-Type": "application/json"
                  },
                  body: JSON.stringify({
                    messaging_product: "whatsapp",
                    status: "read",
                    message_id: message.id
                  })
                }
              );
            } catch (e) {
              console.warn("Could not mark WhatsApp message read:", e.message);
            }
          }
        }
      }
    }

    return res.sendStatus(200);
  } catch (e) {
    console.error("WhatsApp webhook error:", e);
    return res.sendStatus(500);
  }
});

/* Create/open a WhatsApp conversation from Kabtsap */
app.post("/api/whatsapp/conversations", auth, async (req, res) => {
  try {
    if (!whatsappConfigured()) {
      return res.status(503).json({
        error: "WhatsApp Bridge is not configured. Add the WhatsApp Render environment variables first."
      });
    }

    const phone = normalizeWhatsAppPhone(req.body.phone);
    const name = String(req.body.name || "").trim().slice(0, 100);

    if (!phone) {
      return res.status(400).json({
        error: "Enter a valid phone number, for example +256700123456."
      });
    }

    const conversationId = await ensureWhatsAppConversation(req.user.id, phone, name);
    res.status(201).json({ conversationId, phone, name: name || phone });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message || "Could not create WhatsApp conversation." });
  }
});
