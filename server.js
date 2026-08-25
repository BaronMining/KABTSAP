require("dotenv").config();

const express = require("express");
const http = require("http");
const path = require("path");
const cors = require("cors");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Pool } = require("pg");
const { Server } = require("socket.io");

const PORT = Number(process.env.PORT || 10000);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error("JWT_SECRET is required");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, credentials: true }
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const online = new Map();

async function query(text, params = []) {
  return pool.query(text, params);
}

async function initDb() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      username VARCHAR(40) UNIQUE NOT NULL,
      email VARCHAR(160) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      avatar_url TEXT,
      about VARCHAR(160) DEFAULT 'Available on Kabtsap',
      last_seen TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id BIGSERIAL PRIMARY KEY,
      kind VARCHAR(12) NOT NULL CHECK (kind IN ('direct','group')),
      title VARCHAR(100),
      created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE CASCADE,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      role VARCHAR(12) DEFAULT 'member',
      joined_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id BIGSERIAL PRIMARY KEY,
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      body TEXT NOT NULL,
      message_type VARCHAR(20) DEFAULT 'text',
      reply_to BIGINT REFERENCES messages(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      edited_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS message_receipts (
      message_id BIGINT REFERENCES messages(id) ON DELETE CASCADE,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(12) NOT NULL DEFAULT 'delivered',
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS reactions (
      message_id BIGINT REFERENCES messages(id) ON DELETE CASCADE,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      emoji VARCHAR(16) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS statuses (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_members_user ON conversation_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_statuses_expiry ON statuses(expires_at);
  `);
}

function tokenFor(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: "30d" });
}

function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function cleanUser(u) {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    email: u.email,
    avatar_url: u.avatar_url,
    about: u.about,
    last_seen: u.last_seen
  };
}

async function memberOf(conversationId, userId) {
  const r = await query(
    "SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2",
    [conversationId, userId]
  );
  return r.rowCount > 0;
}

async function conversationForUser(id, userId) {
  const r = await query(`
    SELECT c.*
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id=c.id
    WHERE c.id=$1 AND cm.user_id=$2
  `, [id, userId]);
  return r.rows[0];
}

app.get("/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    res.json({ ok: true, app: "Kabtsap", time: new Date().toISOString() });
  } catch (e) {
    res.status(503).json({ ok: false, error: "database_unavailable" });
  }
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, username, email, password } = req.body;
    if (!name || !username || !email || !password || password.length < 6)
      return res.status(400).json({ error: "Name, username, email and a 6+ character password are required." });

    const exists = await query("SELECT id FROM users WHERE lower(username)=lower($1) OR lower(email)=lower($2)", [username, email]);
    if (exists.rowCount) return res.status(409).json({ error: "Username or email already exists." });

    const hash = await bcrypt.hash(password, 12);
    const r = await query(
      "INSERT INTO users(name,username,email,password_hash) VALUES($1,$2,$3,$4) RETURNING *",
      [name.trim(), username.trim().toLowerCase(), email.trim().toLowerCase(), hash]
    );
    const user = cleanUser(r.rows[0]);
    res.status(201).json({ user, token: tokenFor(user) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Registration failed." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { login, password } = req.body;
    const r = await query(
      "SELECT * FROM users WHERE lower(username)=lower($1) OR lower(email)=lower($1)",
      [login || ""]
    );
    if (!r.rowCount || !(await bcrypt.compare(password || "", r.rows[0].password_hash)))
      return res.status(401).json({ error: "Invalid login details." });

    await query("UPDATE users SET last_seen=NOW() WHERE id=$1", [r.rows[0].id]);
    const user = cleanUser(r.rows[0]);
    res.json({ user, token: tokenFor(user) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Login failed." });
  }
});

app.get("/api/me", auth, async (req, res) => {
  const r = await query("SELECT * FROM users WHERE id=$1", [req.user.id]);
  res.json({ user: cleanUser(r.rows[0]) });
});

app.patch("/api/me", auth, async (req, res) => {
  const { name, about, avatar_url } = req.body;
  const r = await query(
    "UPDATE users SET name=COALESCE($1,name), about=COALESCE($2,about), avatar_url=COALESCE($3,avatar_url) WHERE id=$4 RETURNING *",
    [name, about, avatar_url, req.user.id]
  );
  res.json({ user: cleanUser(r.rows[0]) });
});

app.get("/api/users/search", auth, async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) return res.json({ users: [] });
  const r = await query(`
    SELECT id,name,username,avatar_url,about,last_seen
    FROM users
    WHERE id<>$1 AND (username ILIKE $2 OR name ILIKE $2)
    ORDER BY name LIMIT 20
  `, [req.user.id, `%${q}%`]);
  res.json({ users: r.rows });
});

app.post("/api/conversations/direct", auth, async (req, res) => {
  const otherId = Number(req.body.userId);
  if (!otherId || otherId === req.user.id) return res.status(400).json({ error: "Invalid user." });

  const existing = await query(`
    SELECT c.id
    FROM conversations c
    JOIN conversation_members a ON a.conversation_id=c.id AND a.user_id=$1
    JOIN conversation_members b ON b.conversation_id=c.id AND b.user_id=$2
    WHERE c.kind='direct'
    LIMIT 1
  `, [req.user.id, otherId]);
  if (existing.rowCount) return res.json({ conversationId: existing.rows[0].id });

  const c = await query(
    "INSERT INTO conversations(kind,created_by) VALUES('direct',$1) RETURNING id",
    [req.user.id]
  );
  await query("INSERT INTO conversation_members(conversation_id,user_id,role) VALUES($1,$2,'member'),($1,$3,'member')",
    [c.rows[0].id, req.user.id, otherId]);
  res.status(201).json({ conversationId: c.rows[0].id });
});

app.post("/api/conversations/group", auth, async (req, res) => {
  const title = String(req.body.title || "").trim();
  const ids = Array.isArray(req.body.userIds) ? req.body.userIds.map(Number).filter(Boolean) : [];
  if (!title || ids.length < 1) return res.status(400).json({ error: "Group title and at least one other member are required." });

  const c = await query("INSERT INTO conversations(kind,title,created_by) VALUES('group',$1,$2) RETURNING id",
    [title, req.user.id]);
  const members = [...new Set([req.user.id, ...ids])];
  for (const uid of members) {
    await query("INSERT INTO conversation_members(conversation_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [c.rows[0].id, uid, uid === req.user.id ? "admin" : "member"]);
  }
  res.status(201).json({ conversationId: c.rows[0].id });
});

app.get("/api/conversations", auth, async (req, res) => {
  const r = await query(`
    SELECT c.id,c.kind,c.title,c.created_at,
      COALESCE(json_agg(json_build_object(
        'id',u.id,'name',u.name,'username',u.username,'avatar_url',u.avatar_url,'about',u.about,'last_seen',u.last_seen
      ) ORDER BY u.name) FILTER (WHERE u.id IS NOT NULL),'[]') AS members,
      (SELECT row_to_json(m) FROM (
        SELECT id,body,sender_id,created_at
        FROM messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1
      ) m) AS last_message
    FROM conversations c
    JOIN conversation_members mine ON mine.conversation_id=c.id AND mine.user_id=$1
    LEFT JOIN conversation_members cm ON cm.conversation_id=c.id
    LEFT JOIN users u ON u.id=cm.user_id
    GROUP BY c.id
    ORDER BY COALESCE((SELECT created_at FROM messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1), c.created_at) DESC
  `, [req.user.id]);
  res.json({ conversations: r.rows });
});

app.get("/api/conversations/:id/messages", auth, async (req, res) => {
  const id = Number(req.params.id);
  if (!(await memberOf(id, req.user.id))) return res.status(403).json({ error: "Not a member." });

  const r = await query(`
    SELECT m.id,m.conversation_id,m.sender_id,m.body,m.message_type,m.reply_to,m.created_at,m.edited_at,
      u.name AS sender_name,u.username AS sender_username,u.avatar_url AS sender_avatar,
      COALESCE((SELECT json_agg(json_build_object('user_id',rx.user_id,'emoji',rx.emoji))
                FROM reactions rx WHERE rx.message_id=m.id),'[]') AS reactions
    FROM messages m
    LEFT JOIN users u ON u.id=m.sender_id
    WHERE m.conversation_id=$1
    ORDER BY m.created_at ASC
    LIMIT 500
  `, [id]);
  await query(`
    INSERT INTO message_receipts(message_id,user_id,status)
    SELECT m.id,$2,'read' FROM messages m
    WHERE m.conversation_id=$1 AND m.sender_id<>$2
    ON CONFLICT(message_id,user_id) DO UPDATE SET status='read',updated_at=NOW()
  `, [id, req.user.id]);
  res.json({ messages: r.rows });
});

app.post("/api/conversations/:id/messages", auth, async (req, res) => {
  const id = Number(req.params.id);
  if (!(await memberOf(id, req.user.id))) return res.status(403).json({ error: "Not a member." });
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 5000) return res.status(400).json({ error: "Message must be 1-5000 characters." });

  const r = await query(
    "INSERT INTO messages(conversation_id,sender_id,body,message_type,reply_to) VALUES($1,$2,$3,$4,$5) RETURNING *",
    [id, req.user.id, body, req.body.message_type || "text", req.body.reply_to || null]
  );
  const msg = r.rows[0];
  const members = await query("SELECT user_id FROM conversation_members WHERE conversation_id=$1", [id]);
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
  res.status(201).json({ message: full });
});

app.post("/api/messages/:id/reaction", auth, async (req, res) => {
  const messageId = Number(req.params.id);
  const emoji = String(req.body.emoji || "").slice(0, 16);
  const m = await query("SELECT conversation_id FROM messages WHERE id=$1", [messageId]);
  if (!m.rowCount || !(await memberOf(m.rows[0].conversation_id, req.user.id))) return res.status(403).json({ error: "Not allowed." });
  if (!emoji) return res.status(400).json({ error: "Emoji required." });

  await query(`
    INSERT INTO reactions(message_id,user_id,emoji) VALUES($1,$2,$3)
    ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=EXCLUDED.emoji
  `, [messageId, req.user.id, emoji]);
  io.to(`conversation:${m.rows[0].conversation_id}`).emit("reaction:update", { messageId, userId: req.user.id, emoji });
  res.json({ ok: true });
});

app.post("/api/status", auth, async (req, res) => {
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 700) return res.status(400).json({ error: "Status must be 1-700 characters." });
  const r = await query(
    "INSERT INTO statuses(user_id,body,expires_at) VALUES($1,$2,NOW()+INTERVAL '24 hours') RETURNING *",
    [req.user.id, body]
  );
  res.status(201).json({ status: r.rows[0] });
});

app.get("/api/status", auth, async (req, res) => {
  const r = await query(`
    SELECT s.*,u.name,u.username,u.avatar_url
    FROM statuses s JOIN users u ON u.id=s.user_id
    WHERE s.expires_at>NOW()
      AND (s.user_id=$1 OR EXISTS(
        SELECT 1 FROM conversation_members cm1
        JOIN conversation_members cm2 ON cm1.conversation_id=cm2.conversation_id
        WHERE cm1.user_id=$1 AND cm2.user_id=s.user_id
      ))
    ORDER BY s.created_at DESC
  `, [req.user.id]);
  res.json({ statuses: r.rows });
});

app.get("/api/admin/stats", auth, async (req, res) => {
  const user = (await query("SELECT username FROM users WHERE id=$1", [req.user.id])).rows[0];
  if (!user || user.username !== "admin") return res.status(403).json({ error: "Admin only. Use username 'admin' for the initial admin account." });
  const [users, conversations, messages] = await Promise.all([
    query("SELECT COUNT(*)::int AS count FROM users"),
    query("SELECT COUNT(*)::int AS count FROM conversations"),
    query("SELECT COUNT(*)::int AS count FROM messages")
  ]);
  res.json({
    users: users.rows[0].count,
    conversations: conversations.rows[0].count,
    messages: messages.rows[0].count,
    onlineUsers: online.size
  });
});

app.get("/{*splat}", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("Authentication required"));
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error("Invalid token"));
  }
});

io.on("connection", async (socket) => {
  const uid = Number(socket.user.id);
  online.set(uid, socket.id);
  await query("UPDATE users SET last_seen=NOW() WHERE id=$1", [uid]);
  socket.join(`user:${uid}`);
  io.emit("presence:update", { userId: uid, online: true });

  socket.on("conversation:join", async (conversationId) => {
    if (await memberOf(Number(conversationId), uid)) socket.join(`conversation:${conversationId}`);
  });

  socket.on("typing", ({ conversationId, typing }) => {
    socket.to(`conversation:${conversationId}`).emit("typing", { userId: uid, typing: !!typing });
  });

  socket.on("message:read", async ({ messageId }) => {
    const r = await query("SELECT conversation_id FROM messages WHERE id=$1", [messageId]);
    if (!r.rowCount || !(await memberOf(r.rows[0].conversation_id, uid))) return;
    await query(`
      INSERT INTO message_receipts(message_id,user_id,status) VALUES($1,$2,'read')
      ON CONFLICT(message_id,user_id) DO UPDATE SET status='read',updated_at=NOW()
    `, [messageId, uid]);
    io.to(`conversation:${r.rows[0].conversation_id}`).emit("message:read", { messageId, userId: uid });
  });

  socket.on("call:offer", ({ to, offer, callType }) => {
    io.to(`user:${Number(to)}`).emit("call:incoming", { from: uid, offer, callType });
  });
  socket.on("call:answer", ({ to, answer }) => {
    io.to(`user:${Number(to)}`).emit("call:answer", { from: uid, answer });
  });
  socket.on("call:ice", ({ to, candidate }) => {
    io.to(`user:${Number(to)}`).emit("call:ice", { from: uid, candidate });
  });
  socket.on("call:end", ({ to }) => {
    io.to(`user:${Number(to)}`).emit("call:end", { from: uid });
  });

  socket.on("disconnect", async () => {
    if (online.get(uid) === socket.id) {
      online.delete(uid);
      await query("UPDATE users SET last_seen=NOW() WHERE id=$1", [uid]);
      io.emit("presence:update", { userId: uid, online: false });
    }
  });
});

initDb()
  .then(() => {
    server.listen(PORT, "0.0.0.0", () => console.log(`Kabtsap running on 0.0.0.0:${PORT}`));
  })
  .catch((e) => {
    console.error("Database initialization failed:", e);
    process.exit(1);
  });
