# Can You Play?

A private family app that lets a nephew send a single-tap availability request to his uncle (Dae Mohammad) from a PS5 console. The uncle receives a WhatsApp message and replies "Yes" or "No". The PS5 app then shows a green or red status light.

No app store. No SDK. No complex setup — just a web page bookmarked in the PS5 browser.

---

## How It Works

1. The nephew opens the app on the PS5 and presses **"Can You Play?"**
2. The backend sends a WhatsApp message to the uncle: *"Dae Mohammad can you play?"*
3. The uncle replies **"Yes"** or **"No"** on WhatsApp
4. The app updates the status light — 🟢 green for yes, 🔴 red for no

---

## System Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        PS5 Console                              │
│                                                                 │
│   ┌─────────────────────────────────────────────────────────┐   │
│   │  WebKit Browser — "Can You Play?" Web App               │   │
│   │                                                         │   │
│   │   [Can You Play?]  ●  Status Light  ✉ Message          │   │
│   └──────────────┬──────────────────────────────────────────┘   │
└──────────────────│──────────────────────────────────────────────┘
                   │ HTTPS (poll + send)
                   ▼
┌─────────────────────────────────────────────────────────────────┐
│                           AWS                                   │
│                                                                 │
│   ┌──────────────┐     ┌─────────────────────────────────────┐  │
│   │ CloudFront   │     │         API Gateway (HTTP API)      │  │
│   │    + S3      │     │                                     │  │
│   │ (static app) │     │  POST /api/request                  │  │
│   └──────────────┘     │  GET  /api/status                   │  │
│                        │  POST /api/webhook/whatsapp         │  │
│                        └──────────────┬────────────────────--┘  │
│                                       │                         │
│                        ┌──────────────▼──────────────────────┐  │
│                        │         Lambda Functions            │  │
│                        │                                     │  │
│                        │  • request.ts   (send request)      │  │
│                        │  • status.ts    (get state)         │  │
│                        │  • webhookWhatsapp.ts (ingest reply)│  │
│                        └──────┬──────────────┬──────────────-┘  │
│                               │              │                  │
│                   ┌───────────▼──┐    ┌──────▼──────────────┐   │
│                   │   DynamoDB   │    │   Twilio WhatsApp   │   │
│                   │ Session State│    │      Sandbox        │   │
│                   └──────────────┘    └──────────┬──────────┘   │
└──────────────────────────────────────────────────│──────────────┘
                                                   │ WhatsApp message
                                                   ▼
                                        ┌──────────────────────┐
                                        │   Uncle's Phone      │
                                        │                      │
                                        │  "Dae Mohammad can   │
                                        │   you play?"         │
                                        │                      │
                                        │  Reply: Yes / No     │
                                        └──────────────────────┘
```

---

## Stack

| Layer | Technology |
|---|---|
| PS5 Client | HTML / CSS / Vanilla JS (WebKit browser) |
| Hosting | AWS S3 + CloudFront |
| API | AWS API Gateway (HTTP API) |
| Backend | AWS Lambda (Node.js 18, TypeScript) |
| State | AWS DynamoDB (single table) |
| Notifications | Twilio WhatsApp Sandbox |
| IaC | AWS SAM |

---

## Project Structure

```
├── client/               # PS5 web app (HTML + JS)
│   ├── index.html
│   └── app.js
├── src/
│   ├── auth/             # Console ID auth utility
│   ├── dispatcher/       # WhatsApp send + retry logic
│   ├── handlers/         # Lambda handler functions
│   ├── ingestion/        # Twilio webhook + reply validator
│   ├── state/            # DynamoDB state store
│   └── types.ts          # Shared TypeScript interfaces
├── tests/
│   ├── unit/             # Unit tests (Jest)
│   └── property/         # Property-based tests (fast-check)
├── infra/
│   └── template.yaml     # SAM template (Lambda, API GW, DynamoDB, S3, CloudFront)
├── samconfig.toml        # SAM CLI config
├── env.json              # Local dev environment variables
└── SETUP.md              # Setup and deployment guide
```

---

## Quick Start

See [SETUP.md](./SETUP.md) for full setup and deployment instructions.

```bash
# Install dependencies
npm install

# Run tests
npm test

# Build TypeScript
npm run build

# Deploy to AWS (first time — interactive)
sam build
sam deploy --guided
```

---

## Authentication

Each PS5 console is identified by a pre-shared token sent as the `X-Console-ID` HTTP header with every request. Authorized tokens are configured via the `AUTHORIZED_CONSOLE_IDS` Lambda environment variable (comma-separated). Tokens can be revoked via `SESSION_REVOKED_IDS` without redeployment.

---

## Cost

Effectively **$0/month** at private family usage levels — all services stay within the AWS free tier (Lambda, API Gateway, DynamoDB, S3, CloudFront).
