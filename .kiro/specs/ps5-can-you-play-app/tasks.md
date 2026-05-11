# Implementation Plan: Can You Play? PS5 Communication App

## Overview

Implement the "Can You Play?" system as a set of AWS Lambda functions fronted by API Gateway, with a single-page HTML/CSS/JavaScript web app client served from S3 + CloudFront. The backend handles notification dispatch (WhatsApp via Twilio WhatsApp Sandbox), response ingestion, session state management (DynamoDB), and authorization. The PS5 client is a WebKit-compatible web app that polls the backend for status updates.

## Tasks

- [x] 0. Set up local development environment
  - Install prerequisites: Node.js 18+, Java 8+ (for DynamoDB Local JAR), AWS SAM CLI, ngrok
  - Add `dynamodb-local` npm package as a dev dependency; configure Jest `globalSetup`/`globalTeardown` to start/stop DynamoDB Local in-memory automatically during test runs
  - Configure AWS SAM CLI local environment: create `env.json` with local Lambda environment variables pointing to `http://localhost:8000` for DynamoDB
  - Document the full local dev workflow in `SETUP.md`:
    - `npx dynamodb-local` or Jest auto-start for tests
    - `sam local start-api --env-vars env.json` to run Lambda + API Gateway locally on port 3000
    - `ngrok http 3000` to expose local server for Twilio webhook delivery
    - Paste the ngrok URL into the Twilio sandbox webhook config
    - Open `client/index.html` in a browser to use the PS5 web app locally
  - _Requirements: 1.1, 1.2_
  - Initialize Node.js project with TypeScript and development dependencies (ts-node, jest, fast-check, aws-sdk v3, serverless framework or AWS SAM)
  - Create directory structure: `src/` (handlers, dispatcher, ingestion, state, auth, logger, config), `client/` (HTML/CSS/JS), `tests/` (unit, property, integration), `infra/` (IaC — SAM template or serverless.yml)
  - Define core TypeScript interfaces: `SessionState`, `PlayRequest` as specified in the design data models
  - Create `.env.example` documenting all required Lambda environment variables from the configuration table
  - Set up `tsconfig.json` and `jest.config.ts` for the project
  - Create a `SETUP.md` file documenting the one-time PS5 setup steps for the nephew: open the PS5 browser via the Media tab, navigate to the App's URL, and save it as a bookmark
  - _Requirements: 1.1, 4.4, 7.3, 7.4_

- [x] 2. Implement State Store (DynamoDB)
  - [x] 2.1 Implement DynamoDB state store
    - Provision `can-you-play-state` DynamoDB table in the IaC template
    - Implement `getState()`, `setState()`, `resetState()` functions using AWS SDK v3 DynamoDB client
    - Implement all valid state transitions: `unknown → pending`, `pending → affirmative`, `pending → negative`, `any → unknown`
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

  - [x] 2.2 Write unit tests for state store transitions
    - Mock DynamoDB client; test all valid transitions and verify invalid transitions are rejected
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

- [x] 3. Implement Auth Logic
  - [x] 3.1 Implement Auth Logic (shared Lambda utility)
    - Read `AUTHORIZED_CONSOLE_IDS` and `SESSION_REVOKED_IDS` from Lambda environment variables
    - Validate `X-Console-ID` header: reject with HTTP 403 if missing, unauthorized, or revoked
    - Return `{ "error": "Unauthorized" }` on rejection
    - _Requirements: 7.1, 7.4, 7.5_

  - [x] 3.2 Write property test for unauthorized console IDs always rejected (Property 5)
    - **Property 5: Unauthorized console IDs are always rejected**
    - **Validates: Requirements 7.1, 7.4**
    - Generate arbitrary console ID strings not in the authorized list; assert HTTP 403 for each

  - [ ]* 3.3 Write property test for revoked console IDs always rejected (Property 6)
    - **Property 6: Revoked console IDs are always rejected**
    - **Validates: Requirements 7.5**
    - Generate IDs from the revoked set; assert HTTP 403 even when the ID also appears in the authorized list

  - [ ]* 3.4 Write unit tests for Auth Logic
    - Test known authorized ID (passes), known unauthorized ID (403), revoked ID (403)
    - _Requirements: 7.1, 7.4, 7.5_

- [ ] 4. Implement Response Validator and Response Ingestion
  - [x] 4.1 Implement Response Validator
    - Implement `validateReply(text: string, currentState: SessionState): void` following the pseudocode in the design
    - Normalize input with `trim().toLowerCase()` before comparison
    - Transition state to `affirmative` on "yes", `negative` on "no"; discard all other inputs
    - Discard any reply when `currentState.state !== "pending"`
    - Set `responseType` field on the session state when recording a valid response
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 6.6_

  - [ ]* 4.2 Write property test for valid reply records correct response type (Property 1)
    - **Property 1: Valid reply records correct response type**
    - **Validates: Requirements 5.1, 5.2, 6.6**
    - Use `fc.constantFrom("yes","YES","Yes","yEs","no","NO","No","nO")` against pending state; assert correct state and non-null `responseType`

  - [ ]* 4.3 Write property test for invalid reply leaves state unchanged (Property 2)
    - **Property 2: Invalid reply leaves state unchanged**
    - **Validates: Requirements 5.3**
    - Use `fc.string()` filtered to exclude case-insensitive "yes"/"no"; assert state and `responseType` unchanged

  - [ ]* 4.4 Write property test for reply in non-pending state is always discarded (Property 3)
    - **Property 3: Reply in non-pending state is always discarded**
    - **Validates: Requirements 5.4, 5.5**
    - Use `fc.string()` with `fc.constantFrom("unknown","affirmative","negative")` for state; assert state unchanged

  - [ ]* 4.5 Write unit tests for Response Validator
    - Test specific inputs: "yes", "YES", "Yes", "no", "NO", "No", empty string, arbitrary text
    - Test all non-pending states: unknown, affirmative, negative
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [x] 4.6 Implement Twilio WhatsApp webhook response ingestion handler
    - Implement `POST /api/webhook/whatsapp`: verify `X-Twilio-Signature` header using `TWILIO_AUTH_TOKEN` and the webhook URL; return HTTP 403 on invalid signature
    - Extract the `Body` parameter from the Twilio form-encoded webhook payload and pass to Response Validator
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [ ] 5. Implement Notification Dispatcher
  - [x] 5.1 Implement WhatsApp dispatch via Twilio WhatsApp Sandbox
    - Install the `twilio` Node.js SDK
    - Implement `sendWhatsApp(to: string, message: string): Promise<void>` using `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_WHATSAPP_FROM`
    - Send to `UNCLE_WHATSAPP_NUMBER` (prefixed with `whatsapp:`) with message body exactly "Dae Mohammad can you play?"
    - _Requirements: 3.2, 4.1, 4.2_

  - [x] 5.2 Implement Notification Dispatcher with retry logic
    - Implement `dispatch(requestId: string): Promise<void>` following the dispatch flow sequence diagram in the design
    - Enforce 60-second confirmation timeout per attempt; retry up to 3 times with 20-second intervals
    - If all attempts fail, set state to `unknown` and return a failure signal to the API layer
    - Message body MUST always be exactly "Dae Mohammad can you play?" regardless of retry count
    - _Requirements: 3.1, 3.2, 4.2, 4.3_

  - [ ]* 5.3 Write property test for Play_Request message text is invariant (Property 8)
    - **Property 8: Play_Request message text is invariant**
    - **Validates: Requirements 3.2**
    - Use `fc.integer({min:0,max:3})` for retry count; assert message body is always exactly "Dae Mohammad can you play?"

  - [ ]* 5.4 Write property test for retry count bounded at 3 (Property 9)
    - **Property 9: Retry count is bounded at 3**
    - **Validates: Requirements 4.3**
    - Use `fc.integer({min:1,max:5})` to generate failure sequences; assert dispatch attempts never exceed 3

  - [ ]* 5.5 Write unit tests for Notification Dispatcher
    - Test 1st failure → retry, 2nd failure → retry, 3rd failure → retry, all failures → error returned
    - Mock Twilio SDK in all tests
    - _Requirements: 4.2, 4.3_

- [ ] 6. Implement Lambda handler functions
  - [x] 6.1 Implement `POST /api/request` Lambda handler
    - Run auth logic; check current DynamoDB state: if `state === "pending"`, return `in_flight` without dispatching
    - Otherwise, create a `PlayRequest` record, call Dispatcher, and return `{ "status": "sent", "requestId": "uuid" }` on success or `{ "status": "error", "message": "..." }` on failure
    - _Requirements: 3.1, 3.3, 3.4, 3.5_

  - [x] 6.2 Implement `GET /api/status` Lambda handler
    - Run auth logic; read current `SessionState` from DynamoDB
    - Return `{ state, requestId, updatedAt, responseType }` per Requirement 6.6
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

  - [ ]* 6.3 Write property test for in-flight guard prevents duplicate dispatch (Property 7)
    - **Property 7: In-flight guard prevents duplicate dispatch**
    - **Validates: Requirements 3.1, 3.5**
    - Set state to "pending"; generate repeated POST /api/request calls; assert each returns `in_flight` and no new dispatch occurs

  - [ ]* 6.4 Write unit tests for REST API endpoints
    - Test `POST /api/request`: success path, in-flight conflict, dispatcher failure
    - Test `GET /api/status`: each of the four states returned correctly
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 6.1, 6.2, 6.3, 6.4_

- [ ] 7. Checkpoint — Backend complete
  - Ensure all backend unit and property tests pass, ask the user if questions arise.

- [ ] 8. Implement PS5 Web App Client
  - [x] 8.1 Create main screen HTML/CSS layout
    - Create `client/index.html` with a single-page layout: centered "Can You Play?" button (≥30% of shorter screen dimension), Status Light indicator, and a container for the optional third element (confirmation/error message)
    - Ensure no more than three interactive or informational elements are visible at any time
    - Style for PS5 DualSense controller navigation: large tap targets, no hover-only interactions, full-screen layout
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 8.2 Implement client-side JavaScript logic
    - Implement `GET /api/status` polling every 5 seconds; update Status Light on each response
    - Implement button press handler: disable button, `POST /api/request`, show confirmation for ≥3 seconds then re-enable, or show error and re-enable immediately on failure
    - Implement Status Light rendering: green for `affirmative`, red for `negative`, grey for `pending` and `unknown`
    - Send `X-Console-ID` header (read from a client-side config constant) with every request
    - On app load: call `GET /api/status` immediately and render Unknown state if no prior session data
    - _Requirements: 2.2, 3.3, 3.4, 3.5, 6.1, 6.2, 6.3, 6.4, 6.5, 7.4_

  - [ ]* 8.3 Write property test for UI element count never exceeds three (Property 10)
    - **Property 10: UI element count never exceeds three**
    - **Validates: Requirements 2.3**
    - Use `fc.record({ buttonDisabled: fc.boolean(), confirmationVisible: fc.boolean(), errorVisible: fc.boolean() })` to generate all state combinations; assert rendered element count ≤ 3

  - [ ]* 8.4 Write property test for Status_Light rendering matches SessionState (Property 4)
    - **Property 4: Status_Light rendering matches SessionState**
    - **Validates: Requirements 2.2, 6.1, 6.2, 6.3, 6.4**
    - Use `fc.record({ state: fc.constantFrom("unknown","pending","affirmative","negative"), ... })` to generate arbitrary SessionState objects; assert correct light color for each state

  - [ ]* 8.5 Write browser tests for PS5 client (Playwright)
    - Test button state transitions: enabled → disabled on press → re-enabled after confirmation period
    - Test confirmation message visible for ≥3 seconds then dismissed
    - Test error message shown and button immediately re-enabled on API failure
    - Test Status Light renders correct color for each state
    - _Requirements: 2.1, 2.2, 2.3, 3.3, 3.4, 6.1, 6.2, 6.3, 6.4_

- [ ] 9. Implement VoIP feature (optional, feature-flagged)
  - [ ] 9.1 Add VoIP feature flag and voice call UI element
    - Add `VOIP_ENABLED` environment variable; when true and state is `affirmative`, render a voice call button as the third UI element on the main screen
    - Implement retry logic: if the voice call option fails to display, retry once within 3 seconds; show error message if retry fails
    - _Requirements: 8.1, 8.2_

  - [ ] 9.2 Implement outgoing call initiation
    - Implement call initiation to the uncle's configured VoIP endpoint when the Nephew presses the call button
    - Implement 30-second connection timeout: terminate call attempt and display error if connection not established within 30 seconds
    - _Requirements: 8.3, 8.5_

  - [ ] 9.3 Implement incoming call notification via Notification_Service
    - Implement Notification_Service sending a call notification to the uncle's device when an incoming call is placed
    - Present accept/decline options in the notification
    - _Requirements: 8.4_

- [ ] 10. Infrastructure, deployment, and end-to-end integration tests
  - [x] 10.1 Define AWS infrastructure as code
    - Write SAM template (or serverless.yml) defining: API Gateway HTTP API, 4 Lambda functions, DynamoDB table (`can-you-play-state`), S3 bucket + CloudFront distribution for the web client, IAM roles with least-privilege DynamoDB access
    - Configure Lambda environment variables from the configuration table
    - _Requirements: 3.1, 4.1, 4.4, 7.1, 7.4_

  - [ ] 10.2 Deploy static web app client to S3 + CloudFront
    - Build and upload `client/` to the S3 bucket; configure CloudFront to serve it over HTTPS
    - Update `SETUP.md` with the final CloudFront URL for the nephew's PS5 bookmark
    - _Requirements: 1.1, 1.2_

  - [ ]* 10.3 Write integration tests for end-to-end flow
    - Test: `POST /api/request` → mock Twilio dispatch confirmation → `POST /api/webhook/whatsapp` (Twilio-format payload) → `GET /api/status` returns correct affirmative/negative state
    - Test Twilio webhook signature validation (valid and tampered signatures)
    - Test unauthorized access returns HTTP 403
    - Use Twilio test credentials and DynamoDB Local for mocks
    - _Requirements: 3.1, 4.1, 4.2, 5.1, 5.2, 6.1, 6.2, 7.1_

- [ ] 11. Final checkpoint — Ensure all tests pass
  - Ensure all unit, property, integration, and browser tests pass. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Twilio SDK must be mocked in unit and property tests; `dynamodb-local` npm package used for integration tests (no Docker required — runs as a JAR via Java 8+)
- Local dev loop: `sam local start-api` + `dynamodb-local` + `ngrok http 3000` + open `client/index.html` in browser
- The PS5 client is served from S3 + CloudFront over HTTPS in production; locally it runs as a static file in any browser
- The `X-Console-ID` header is the sole authentication mechanism for the PS5 client
- Property tests use **fast-check** and run a minimum of 100 iterations each
- Estimated monthly AWS cost at private family usage: ~$0 (within free tier for Lambda, API Gateway, DynamoDB, S3, and CloudFront)
- For future VoIP support, migrate the backend to a persistent runtime (e.g., Fly.io or EC2) and integrate Twilio for WebRTC signalling and TURN

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0"] },
    { "id": 1, "tasks": ["1"] },
    { "id": 2, "tasks": ["2.1", "3.1"] },
    { "id": 3, "tasks": ["2.2", "3.2", "4.1"] },
    { "id": 4, "tasks": ["3.3", "3.4", "4.2", "4.3", "4.4", "4.5", "5.1"] },
    { "id": 5, "tasks": ["4.6", "5.2", "6.1", "6.2"] },
    { "id": 6, "tasks": ["5.3", "5.4", "5.5", "6.3", "6.4"] },
    { "id": 7, "tasks": ["8.1"] },
    { "id": 8, "tasks": ["8.2"] },
    { "id": 9, "tasks": ["8.3", "8.4", "8.5", "9.1"] },
    { "id": 10, "tasks": ["9.2", "9.3", "10.1"] },
    { "id": 11, "tasks": ["10.2"] }
  ]
}
```
