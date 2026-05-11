# Setup Guide — Can You Play? PS5 Communication App

---

## One-time PS5 Setup (for the Nephew)

Follow these steps once to add the app to your PS5 Media tab as a bookmark.

1. **Turn on your PS5** and navigate to the home screen.
2. **Open the Media tab** — press the PS button, then scroll right to the Media tab in the control centre.
3. **Launch the built-in web browser** — scroll down in the Media tab until you see the web browser tile and press X.
4. **Navigate to the app URL** — use the on-screen keyboard to type the app's CloudFront URL (your administrator will provide this, e.g. `https://d1234abcd.cloudfront.net`). Press Enter.
5. **Wait for the app to load** — the main screen with the "Can You Play?" button should appear within 10 seconds on a standard home broadband connection.
6. **Save as a bookmark** — press the Options button on the DualSense controller while the page is loaded, then select "Add to Bookmarks". Give it a name like "Can You Play?" and confirm.
7. **Access it next time** — open the Media tab, scroll to the browser, and your bookmark will be listed. Press X to launch the app directly.

> **Tip:** If the app fails to load, check that your PS5 is connected to the internet and that the CloudFront URL is correct.

---

## Local Development Workflow

### Prerequisites

Install the following tools before starting:

| Tool | Version | Notes |
|---|---|---|
| **Node.js** | 18 or later | [nodejs.org](https://nodejs.org) |
| **Java** | 8 or later | Required to run the DynamoDB Local JAR |
| **AWS SAM CLI** | Latest | [Installation guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) |
| **ngrok** | Latest | [ngrok.com](https://ngrok.com) — used to expose your local server to Twilio |

### Install dependencies

```bash
npm install
```

### Run tests (DynamoDB Local starts and stops automatically)

```bash
npm test
```

Jest's `globalSetup` starts DynamoDB Local in-memory on port **8001** before the test suite runs, and `globalTeardown` stops it afterwards. No manual steps required.

To run only unit, property, or integration tests:

```bash
npm run test:unit
npm run test:property
npm run test:integration
```

### Run DynamoDB Local manually (for SAM local)

```bash
npx dynamodb-local start -port 8000 -inMemory
```

This starts DynamoDB Local on port **8000**, which is the port referenced in `env.json` for SAM local.

### Run Lambda + API Gateway locally

```bash
npm run build
sam local start-api --env-vars env.json
```

The API will be available at `http://localhost:3000`.

### Expose local server to Twilio via ngrok

In a separate terminal:

```bash
ngrok http 3000
```

ngrok will print a public HTTPS URL such as `https://abc123.ngrok.io`. Copy this URL.

### Configure Twilio webhook

1. Log in to the [Twilio Console](https://console.twilio.com).
2. Navigate to **Messaging → Try it out → Send a WhatsApp message** (Sandbox settings).
3. In the **"When a message comes in"** field, paste your ngrok URL followed by `/api/webhook/whatsapp`, e.g.:
   ```
   https://abc123.ngrok.io/api/webhook/whatsapp
   ```
4. Set the HTTP method to **POST** and save.

### Open the PS5 web app locally

Open `client/index.html` directly in any browser:

```bash
# macOS / Linux
open client/index.html

# Windows
start client/index.html
```

Or serve it with a simple HTTP server:

```bash
npx serve client
```

Then open `http://localhost:3000` (or the port shown by `serve`) in your browser.

---

## Environment Variables Reference

See `.env.example` for a full list of required environment variables. Copy it to `.env` and fill in your values for local development:

```bash
cp .env.example .env
```

| Variable | Description |
|---|---|
| `AUTHORIZED_CONSOLE_IDS` | Comma-separated list of authorized PS5 console IDs |
| `UNCLE_WHATSAPP_NUMBER` | Uncle's WhatsApp number (`whatsapp:+447...`) |
| `TWILIO_ACCOUNT_SID` | Twilio Account SID |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token |
| `TWILIO_WHATSAPP_FROM` | Twilio sandbox number (`whatsapp:+14155238886`) |
| `DYNAMODB_TABLE_STATE` | DynamoDB table name (default: `can-you-play-state`) |
| `SESSION_REVOKED_IDS` | Comma-separated revoked console IDs (optional) |
| `VOIP_ENABLED` | Feature flag for VoIP (`true`/`false`, default: `false`) |
