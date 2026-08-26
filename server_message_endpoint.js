/* ============================================================
   3) MESSAGE ENDPOINT PATCH
   Replace the beginning of POST /api/conversations/:id/messages
   with this version. It supports both Kabtsap and WhatsApp chats.
   ============================================================ */

app.post("/api/conversations/:id/messages", auth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const conv = await conversationForUser(id, req.user.id);
    if (!conv) return res.status(403).json({ error: "Not a member." });

    const body = String(req.body.body || "").trim();
    if (!body || body.length > 5000)
      return res.status(400).json({ error: "Message must be 1-5000 characters." });

    /* WhatsApp conversation */
    if (conv.channel === "whatsapp") {
      if (!conv.external_wa_id && !conv.external_phone)
        return res.status(400).json({ error: "WhatsApp contact has no phone number." });

      try {
        const wa = await sendWhatsAppText(
          conv.external_wa_id || conv.external_phone,
          body
        );

        const wamid = wa?.messages?.[0]?.id || null;

        const r = await query(`
          INSERT INTO messages(
            conversation_id,sender_id,body,message_type,external_message_id,external_status
          )
          VALUES($1,$2,$3,'whatsapp',$4,'sent')
          RETURNING *
        `, [id, req.user.id, body, wamid]);

        const full = (await query(`
          SELECT m.*,u.name AS sender_name,u.username AS sender_username,u.avatar_url AS sender_avatar
          FROM messages m
          LEFT JOIN users u ON u.id=m.sender_id
          WHERE m.id=$1
        `, [r.rows[0].id])).rows[0];

        io.to(`user:${req.user.id}`).emit("message:new", full);
        io.to(`conversation:${id}`).emit("message:new", full);

        return res.status(201).json({ message: full, whatsapp: wa });
      } catch (e) {
        return res.status(502).json({ error: e.message || "WhatsApp send failed." });
      }
    }

    /* Existing Kabtsap-to-Kabtsap flow */
    const r = await query(
      "INSERT INTO messages(conversation_id,sender_id,body,message_type,reply_to) VALUES($1,$2,$3,$4,$5) RETURNING *",
      [id, req.user.id, body, req.body.message_type || "text", req.body.reply_to || null]
    );

    const msg = r.rows[0];
    const members = await query(
      "SELECT user_id FROM conversation_members WHERE conversation_id=$1",
      [id]
    );

    for (const m of members.rows) {
      if (Number(m.user_id) !== Number(req.user.id)) {
        await query(
          "INSERT INTO message_receipts(message_id,user_id,status) VALUES($1,$2,'delivered') ON CONFLICT DO NOTHING",
          [msg.id, m.user_id]
        );
      }
    }

    const full = (await query(`
      SELECT m.*,u.name AS sender_name,u.username AS sender_username,u.avatar_url AS sender_avatar
      FROM messages m LEFT JOIN users u ON u.id=m.sender_id WHERE m.id=$1
    `, [msg.id])).rows[0];

    for (const m of members.rows) {
      io.to(`user:${m.user_id}`).emit("message:new", full);
    }

    return res.status(201).json({ message: full });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Could not send message." });
  }
});
