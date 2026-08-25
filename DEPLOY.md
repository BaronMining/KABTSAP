# Kabtsap deployment

## 1. GitHub
```bash
git init
git add .
git commit -m "Kabtsap full-stack v1"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/kabtsap.git
git push -u origin main
```

## 2. Render
Use Render Blueprint:
- New -> Blueprint
- Select the GitHub repository
- Review `render.yaml`
- Apply

The Blueprint creates:
- `kabtsap` Node web service
- `kabtsap-db` PostgreSQL database

The server listens on `0.0.0.0:$PORT` and exposes `/health`.

## 3. After deployment
Open the Render service URL. Create an account, then search for another user by username to start a direct chat.

For a production release, add:
- a custom domain
- a managed object store for media
- push notifications
- TURN servers for reliable WebRTC
- real end-to-end encryption with audited protocols
- rate limits, CAPTCHA/abuse controls, email/phone verification
- backups and monitoring
