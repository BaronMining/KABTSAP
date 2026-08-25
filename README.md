# Kabtsap

Kabtsap is a WhatsApp-style real-time chat application built as a single deployable Node.js service.

## Included
- Registration and login with JWT
- PostgreSQL persistence
- One-to-one and group conversations
- Real-time messages with Socket.IO
- Online/offline presence
- Typing indicators
- Sent/delivered/read message states
- Message reactions
- Contacts/user search
- Status updates
- Basic voice/video call signaling with WebRTC
- Admin statistics endpoint
- Responsive web UI
- Render Blueprint (`render.yaml`)
- Dockerfile

## Important security note
This is a working MVP/foundation, not a finished security-certified WhatsApp replacement. True production end-to-end encryption, media/object storage, abuse prevention, push notifications, account recovery, device-key management, and production WebRTC TURN infrastructure should be added and independently audited before handling sensitive communications.

## Run locally
1. Install Node.js 20+ and PostgreSQL.
2. Create a database named `kabtsap`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` and `JWT_SECRET`.
4. Run `npm install`.
5. Run `npm start`.
6. Open http://localhost:10000

## Deploy to Render
Push this folder to GitHub. In Render choose **New > Blueprint** and select the repository. The included `render.yaml` provisions the web service and PostgreSQL database.

Render web services must listen on `0.0.0.0` and the `PORT` environment variable; Kabtsap does this automatically.

## GitHub
```bash
git init
git add .
git commit -m "Initial Kabtsap full-stack app"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/kabtsap.git
git push -u origin main
```
