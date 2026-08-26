# Kabtsap WhatsApp Bridge — setup

This patch adds a WhatsApp Cloud API bridge to the existing Kabtsap project.

## What it does

Kabtsap user:
  1. Clicks the new 💬+ button.
  2. Enters a WhatsApp phone number.
  3. Sends messages from the normal Kabtsap chat box.
  4. Replies from WhatsApp arrive back in Kabtsap through the webhook.

Important: the WhatsApp recipient sees the message as coming from the
WhatsApp Business number connected to Meta, not as the Kabtsap user's
personal WhatsApp identity.

## Files to change

1. `.env.example` — replace/add the WhatsApp variables.
2. `server.js` — apply the DB migration, bridge routes, conversation query
   fields, message GET fields, and replace the message POST endpoint.
3. `public/index.html` — add the new WhatsApp button.
4. `public/app.js` — apply the frontend patches.

No new npm dependency is required because Node 20 already includes `fetch`.

## Render environment variables

Add these in Render > Environment:

WHATSAPP_API_VERSION=v25.0
WHATSAPP_ACCESS_TOKEN=<your Meta system-user access token>
WHATSAPP_PHONE_NUMBER_ID=<your WhatsApp phone-number ID>
WHATSAPP_WABA_ID=<your WhatsApp Business Account ID>
WHATSAPP_VERIFY_TOKEN=<a random secret you choose>
WHATSAPP_OWNER_USERNAME=admin
WHATSAPP_DEFAULT_COUNTRY_CODE=256

Do NOT put the access token in GitHub.

## Meta webhook URL

After deployment, set the callback URL to:

https://kabtsap.onrender.com/api/whatsapp/webhook

Verification token must exactly match WHATSAPP_VERIFY_TOKEN.

Subscribe the WABA to the app and enable the messages webhook field.

## Important Meta requirements

The Cloud API requires a Meta business portfolio, WhatsApp Business Account,
and business phone number. A system-user access token with the appropriate
WhatsApp business messaging permission is used for sending.

For the first test, use Meta's test number/test recipient if available.
Production messaging is subject to Meta's WhatsApp policies, recipient
opt-in/conversation rules, templates where required, and message pricing.

## Current architecture limitation

This V1 bridge uses ONE WhatsApp Business number as the Kabtsap bridge.
WHATSAPP_OWNER_USERNAME is the default inbox owner for brand-new inbound
WhatsApp contacts.

If you later want every Kabtsap user to connect their own WhatsApp Business
number, we should build multi-tenant WhatsApp onboarding/Embedded Signup.
