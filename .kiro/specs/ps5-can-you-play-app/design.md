# Design Document: Can You Play? PS5 Communication App

## Overview

"Can You Play?" is a closed, private family communication app that lets a nephew send a single-tap availability request to his uncle (Dae Mohammad) from a PS5 console. The uncle receives the request via WhatsApp and replies "Yes" or "No". The PS5 app then displays a green or red status light accordingly.

### Key Design Decisions

**PS5 Client as a Web App (WebKit):** Sony's official PS5 SDK requires a registered business entity through the PlayStation Partners program, which is not practical for a private family app. Instead, the PS5 client is implemented as a web application served over HTTPS and accessed through the PS5's built-in WebKit browser (found in the Media tab). The nephew sets it up once by navigating to the App's URL in the PS5 browser and saving it as a bookmark — after that it is accessible directly from the Media tab with a single button press. This approach requires no SDK license, no console jailbreak, no dev kit, and no app store submission while still delivering a full-screen, controller-navigable experience.

**Backend as AWS Lambda + API Gateway:** The backend is deployed as a set of AWS Lambda functions fronted by API Gateway (HTTP API). Each REST endpoint maps to a dedicated Lambda function. Session state is stored in DynamoDB (single table) rather than in-memory, since Lambda functions are stateless and ephemeral. The static PS5 web app client is served from S3 via CloudFront. This architecture costs effectively $0/month at private family usage levels and scales automatically. The `PORT` environment variable is not used in this deployment model.

**Notification Channel:** WhatsApp is the sole notification channel, delivered via the **Twilio WhatsApp Sandbox** to the Uncle's personal WhatsApp number. The Twilio Sandbox requires a one-time opt-in from the Uncle (sending a join code to the Twilio sandbox number), after which messages are delivered free of charge. No Meta Business Account, no separate phone number, and no template approval process are required. Channel configuration is managed via environment variables.

**Polling for Status Updates:** The PS5 client polls the backend every 5 seconds for the current response state. This avoids the complexity of WebSocket connections through the PS5 browser's WebKit layer while still meeting the 10-second update requirement (Requirement 6.5).

---

## Architecture

```mermaid
graph TD
    subgraph PS5 Console
        A[WebKit Browser\nWeb App Client]
    end

    subgraph AWS
        CF[CloudFront + S3\nStatic Web App]
        APIGW[API Gateway\nHTTP API]
        L1[Lambda: POST /api/request]
        L2[Lambda: GET /api/status]
        L3[Lambda: POST /api/webhook/whatsapp]
        L4[Lambda: GET /api/webhook/whatsapp]
        DB[DynamoDB\nSession State]
    end

    subgraph Notification Channel
        I[WhatsApp\nTwilio Sandbox]
    end

    subgraph Uncle's Device
        K[WhatsApp]
    end

    A -- HTTPS (static assets) --> CF
    A -- HTTPS REST (poll + send) --> APIGW
    APIGW --> L1
    APIGW --> L2
    APIGW --> L3
    APIGW --> L4
    L1 --> DB
    L2 --> DB
    L3 --> DB
    L4 --> DB
    L1 --> I
    I --> K
    K -- Webhook POST --> L3
```

### Component Responsibilities

| Component | Responsibility |
|---|---|
| CloudFront + S3 | Serves the static PS5 web app client over HTTPS |
| API Gateway | Routes HTTP requests to the appropriate Lambda function |
| Lambda functions | Stateless handlers for each endpoint; enforce auth, dispatch, ingest, and query state |
| DynamoDB | Persistent session state across Lambda invocations |
| Notification Dispatcher (in Lambda) | Sends Play_Request via Twilio WhatsApp Sandbox, handles retries |
| Response Ingestion (in Lambda) | Receives uncle's WhatsApp reply via Twilio webhook, validates and records it |
| Auth logic (in each Lambda) | Validates X-Console-ID against AUTHORIZED_CONSOLE_IDS before processing |

---

## Components and Interfaces

### 1. Web App Client

A single-page HTML/CSS/JavaScript application served over HTTPS. Designed for PS5 DualSense controller navigation (large tap targets, no hover-only interactions).

**Pages / States:**

- **Main Screen** — contains exactly the elements required by Requirement 2:
  - "Can You Play?" request button (centered, ≥30% of shorter screen dimension)
  - Status Light indicator (Unknown / Pending / Available / Unavailable)
  - Optional third element: transient confirmation or error message (auto-dismisses after ≥3 s)

**Client-Side Logic:**

```
on load:
  GET /api/status  → render Status_Light (apply expiry check)
  start polling every 5 s

on button press (if not disabled):
  disable button
  show "Waiting..." message
  POST /api/request
  if success:
    hide "Waiting..." message
    show confirmation message for 3 s
    re-enable button after 3 s
  if error:
    hide "Waiting..." message
    show error message ("Notification could not be sent. Please retry.")
    re-enable button immediately

poll tick:
  GET /api/status
  apply expiry check → render Status_Light

expiry check (client-side):
  if state == "affirmative" or "negative":
    if now - respondedAt > 10 minutes:
      render Status_Light as Unknown (grey)
    else:
      render Status_Light as normal
  else:
    render Status_Light as normal
```

**Console Identifier:** The PS5 browser sends a fixed `X-Console-ID` header (a pre-shared token stored in the web app's configuration) with every request. This is the mechanism for Requirement 7.4 console authentication.

### 2. REST API Endpoints

Base URL: `https://<api-gateway-id>.execute-api.<region>.amazonaws.com` (or a custom domain via Route 53)

All endpoints require the `X-Console-ID` header. Each Lambda function validates it against the `AUTHORIZED_CONSOLE_IDS` environment variable (comma-separated list) before processing the request.

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/request` | Send a Play_Request to the uncle |
| `GET` | `/api/status` | Get current session state |
| `POST` | `/api/webhook/whatsapp` | Twilio inbound WhatsApp webhook |
| `GET` | `/api/webhook/whatsapp` | Twilio webhook validation (optional) |

#### POST /api/request

Request headers: `X-Console-ID: <token>`

Response (success):
```json
{ "status": "sent", "requestId": "uuid" }
```

Response (in-flight conflict):
```json
{ "status": "in_flight", "message": "A request is already pending." }
```

Response (error):
```json
{ "status": "error", "message": "Notification could not be sent." }
```

#### GET /api/status

Response:
```json
{
  "state": "unknown" | "pending" | "affirmative" | "negative",
  "requestId": "uuid | null",
  "updatedAt": "ISO8601 timestamp | null",
  "respondedAt": "ISO8601 timestamp | null"
}
```

The client uses `respondedAt` to apply the 10-minute expiry check locally (Requirement 6.7). The server always returns the raw recorded state; expiry rendering is client-side only.

### 3. Notification Dispatcher

Responsible for sending the Play_Request message via WhatsApp and managing retries.

**Dispatch Flow:**

```mermaid
sequenceDiagram
    participant API
    participant Dispatcher
    participant Twilio
    participant StateStore

    API->>Dispatcher: dispatch(requestId)
    Dispatcher->>Twilio: send("Dae Mohammad can you play?")
    alt Confirmation within 60 s
        Twilio-->>Dispatcher: dispatch_confirmed
        Dispatcher->>StateStore: set state = pending
    else No confirmation (retry up to 3×, 20 s apart)
        loop up to 3 retries
            Dispatcher->>Twilio: retry send
        end
        Dispatcher->>API: notify failure
        API->>Client: error response
    end
```

### 4. Response Ingestion

**WhatsApp path:** Twilio delivers inbound WhatsApp messages to `POST /api/webhook/whatsapp` as an HTTP POST with form-encoded parameters. The handler:
1. Verifies the `X-Twilio-Signature` header using the configured `TWILIO_AUTH_TOKEN` and the webhook URL.
2. Extracts the `Body` parameter from the Twilio webhook payload.
3. Passes the text to the Response Validator.

**Response Validator:**

```
function validateReply(text, currentState):
  if currentState != "pending":
    discard (no active request or already answered)
    return
  normalized = text.trim().toLowerCase()
  if normalized == "yes":
    record affirmative
  else if normalized == "no":
    record negative
  else:
    discard (invalid reply)
```

### 5. State Store (DynamoDB)

Session state is persisted in a single DynamoDB table. Since Lambda functions are stateless, DynamoDB is the source of truth across all invocations.

**Table name:** `can-you-play-state`
**Partition key:** `pk` (string, value: `"SESSION"` for the single active session)

**Item schema:**

```typescript
interface SessionState {
  pk: "SESSION";
  state: "unknown" | "pending" | "affirmative" | "negative";
  requestId: string | null;
  sentAt: string | null;        // ISO 8601
  respondedAt: string | null;   // ISO 8601
  responseType: "affirmative" | "negative" | null;
}
```

State transitions:

```
unknown → pending      (on successful dispatch)
pending → affirmative  (on "yes" reply)
pending → negative     (on "no" reply)
any     → unknown      (on new session reset)
```

### 6. Auth Logic (per Lambda)

Each Lambda function validates `X-Console-ID` against `AUTHORIZED_CONSOLE_IDS` and `SESSION_REVOKED_IDS` environment variables. On failure:
- Returns HTTP 403 with `{ "error": "Unauthorized" }`

### SessionState (DynamoDB item)

```typescript
interface SessionState {
  pk: "SESSION";                // DynamoDB partition key
  state: "unknown" | "pending" | "affirmative" | "negative";
  requestId: string | null;     // UUID of the current Play_Request
  sentAt: string | null;        // ISO 8601 — when the Play_Request was dispatched
  respondedAt: string | null;   // ISO 8601 — when the Response was recorded
  responseType: "affirmative" | "negative" | null;  // Req 6.6
}
```

### PlayRequest

```typescript
interface PlayRequest {
  requestId: string;          // UUID
  message: string;            // Always "Dae Mohammad can you play?"
  channel: "whatsapp";
  dispatchedAt: string;       // ISO 8601
  confirmationReceivedAt: string | null;  // ISO 8601
  retryCount: number;         // 0–3
  status: "dispatching" | "confirmed" | "failed";
}
```

### AuditEntry

Removed — audit logging has been dropped from the design.

### Configuration (Lambda environment variables)

| Variable | Description | Required |
|---|---|---|
| `AUTHORIZED_CONSOLE_IDS` | Comma-separated list of authorized console tokens | Yes |
| `UNCLE_WHATSAPP_NUMBER` | Uncle's personal WhatsApp number (E.164, e.g. `whatsapp:+447...`) | Yes |
| `TWILIO_ACCOUNT_SID` | Twilio Account SID | Yes |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token (also used for webhook signature verification) | Yes |
| `TWILIO_WHATSAPP_FROM` | Twilio sandbox number (e.g. `whatsapp:+14155238886`) | Yes |
| `DYNAMODB_TABLE_STATE` | DynamoDB table name for session state (default: `can-you-play-state`) | Yes |
| `SESSION_REVOKED_IDS` | Comma-separated list of revoked console IDs | No |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Valid reply records correct response type

*For any* string that equals "yes" or "no" (case-insensitive) received while the session is in the "pending" state, the response validator SHALL transition the session to the corresponding state ("affirmative" for "yes", "negative" for "no") and SHALL set `responseType` to the matching value, never null.

**Validates: Requirements 5.1, 5.2, 6.6**

### Property 2: Invalid reply leaves state unchanged

*For any* string that does not equal "yes" or "no" (case-insensitive), passing it to the response validator when a request is pending SHALL leave the session state and `responseType` unchanged.

**Validates: Requirements 5.3**

### Property 3: Reply in non-pending state is always discarded

*For any* reply text and any session state that is not "pending" (i.e., unknown, affirmative, or negative), the response validator SHALL leave the session state unchanged. This covers both the case where no request is active (Req 5.4) and the case where a response has already been recorded (Req 5.5).

**Validates: Requirements 5.4, 5.5**

### Property 4: Status_Light rendering matches SessionState (with expiry)

*For any* SessionState value and current timestamp, the Status_Light rendered by the client SHALL display:
- Available (green) if and only if `state == "affirmative"` AND `now - respondedAt ≤ 10 minutes`
- Unavailable (red) if and only if `state == "negative"` AND `now - respondedAt ≤ 10 minutes`
- Unknown (grey) if `state == "affirmative"` or `"negative"` AND `now - respondedAt > 10 minutes`
- Pending (grey) if `state == "pending"`
- Unknown (grey) if `state == "unknown"`

**Validates: Requirements 2.2, 6.1, 6.2, 6.3, 6.4, 6.7**

### Property 5: Unauthorized console IDs are always rejected

*For any* request carrying a console ID that is not in the `AUTHORIZED_CONSOLE_IDS` list, the Auth Logic SHALL return a 403 response, regardless of the endpoint or payload content.

**Validates: Requirements 7.1, 7.4**

### Property 6: Revoked console IDs are always rejected

*For any* request carrying a console ID that appears in `SESSION_REVOKED_IDS`, the Auth Middleware SHALL reject the request with a 403 response, even if the same ID also appears in `AUTHORIZED_CONSOLE_IDS`.

**Validates: Requirements 7.5**

### Property 7: In-flight guard prevents duplicate dispatch

*For any* session in the "pending" state, a subsequent POST /api/request SHALL return an `in_flight` status and SHALL NOT dispatch a new notification, leaving the session state unchanged.

**Validates: Requirements 3.1, 3.5**

### Property 8: Play_Request message text is invariant

*For any* dispatched Play_Request, the message body delivered to the uncle SHALL be exactly "Dae Mohammad can you play?" regardless of how many retries have occurred.

**Validates: Requirements 3.2**

### Property 9: Retry count is bounded at 3

*For any* sequence of primary channel failures, the Notification Dispatcher SHALL attempt delivery at most 3 times on the primary channel before either switching to the fallback channel (if configured) or reporting failure. The retry count SHALL never exceed 3.

**Validates: Requirements 4.3**

### Property 10: UI element count never exceeds three

*For any* combination of app state (button enabled/disabled, "Waiting..." visible, confirmation message visible, error message visible), the number of interactive or informational UI elements rendered on the main screen SHALL be at most 3. The "Waiting..." message, confirmation message, and error message are mutually exclusive — only one may be visible at a time.

**Validates: Requirements 2.3**

### Property 11: Response expiry renders Unknown after 10 minutes

*For any* SessionState with `state == "affirmative"` or `"negative"` and a `respondedAt` timestamp more than 10 minutes in the past, the client's expiry check SHALL render the Status_Light as Unknown (grey), regardless of the recorded state value.

**Validates: Requirement 6.7**

---

## Error Handling

### Notification Dispatch Failures

| Scenario | Behavior |
|---|---|
| Twilio API returns error on first attempt | Retry up to 3 times with 20 s interval |
| All retries exhausted | Set state to `unknown`, return error to client, display error message on PS5 |
| Dispatch times out (>60 s for confirmation) | Treat as failure, begin retry sequence |

### Response Ingestion Failures

| Scenario | Behavior |
|---|---|
| Twilio webhook signature invalid | Return HTTP 403, discard message |
| Reply text not "yes" or "no" | Discard silently (Req 5.3) |
| Reply arrives with no active request | Discard silently (Req 5.4) |

### Client-Side Failures

| Scenario | Behavior |
|---|---|
| POST /api/request returns error (all retries exhausted) | Hide "Waiting..." message, show exact error message "Could not reach Dae Mohammad. Please try again.", re-enable button immediately |
| GET /api/status fails (network error) | Retain last known state, retry on next poll tick |
| App launched with no prior session | Display Unknown state (Req 6.4) |
| Response recorded > 10 minutes ago | Client renders Unknown (grey) regardless of recorded state (Req 6.7) |

### Authentication Failures

| Scenario | Behavior |
|---|---|
| Unknown console ID | HTTP 403, client shows "device not authorized" |
| Revoked console ID | HTTP 403, client shows "session inactive" |

---

## Testing Strategy

### Dual Testing Approach

Unit tests cover specific examples, edge cases, and error conditions. Property-based tests verify universal properties across all inputs. Both are necessary for comprehensive coverage.

### Property-Based Testing

The backend logic — particularly the response validator and state machine — is well-suited for property-based testing. The chosen library is **fast-check** (TypeScript/JavaScript), which integrates naturally with the Node.js/Express backend.

Each property test runs a minimum of **100 iterations**.

Tag format: `Feature: ps5-can-you-play-app, Property {N}: {property_text}`

| Property | Test Focus | fast-check Arbitraries |
|---|---|---|
| P1: Valid reply records correct response type | Generate all case variations of "yes" and "no" against pending state | `fc.constantFrom("yes","YES","Yes","yEs","no","NO","No","nO")` |
| P2: Invalid reply leaves state unchanged | Generate arbitrary strings excluding "yes"/"no" variants | `fc.string()` filtered to exclude case-insensitive yes/no |
| P3: Reply in non-pending state discarded | Generate any reply text against non-pending states | `fc.string()`, `fc.constantFrom("unknown","affirmative","negative")` |
| P4: Status_Light rendering matches SessionState (with expiry) | Generate arbitrary SessionState objects with timestamps both within and beyond 10-minute expiry | `fc.record({ state: fc.constantFrom("unknown","pending","affirmative","negative"), respondedAt: fc.option(fc.date()), ... })` |
| P5: Unauthorized IDs always rejected | Generate arbitrary console ID strings not in allowlist | `fc.string()` filtered to exclude authorized IDs |
| P6: Revoked IDs always rejected | Generate IDs from revoked list | `fc.constantFrom(...)` from revoked set |
| P7: In-flight guard prevents duplicate dispatch | Generate requests against pending state | `fc.record(...)` with state = "pending" |
| P8: Message text invariant | Generate retry count combinations | `fc.integer({min:0,max:3})` |
| P9: Retry count bounded at 3 | Generate failure sequences of length 1–5 | `fc.integer({min:1,max:5})` |
| P10: UI element count ≤ 3 | Generate all combinations of button/waiting/confirmation/error visibility | `fc.record({ buttonDisabled: fc.boolean(), waitingVisible: fc.boolean(), confirmationVisible: fc.boolean(), errorVisible: fc.boolean() })` |
| P11: Response expiry renders Unknown after 10 minutes | Generate affirmative/negative states with respondedAt > 10 min ago | `fc.record({ state: fc.constantFrom("affirmative","negative"), respondedAt: fc.date({max: new Date(Date.now() - 600001)}) })` |

### Unit Tests

- Response validator: specific "yes", "YES", "Yes", "no", "NO", "No" inputs
- State transitions: all valid and invalid transitions
- Auth logic: known authorized ID, known unauthorized ID, revoked ID
- Retry logic: 1st failure, 2nd failure, 3rd failure, all retries exhausted
- Twilio webhook signature verification: valid and tampered signatures

### Integration Tests

- End-to-end: POST /api/request → mock Twilio dispatch → POST /api/webhook/whatsapp → GET /api/status returns correct state
- Unauthorized access returns HTTP 403

### Testing Notes

- Twilio API is mocked in unit and property tests using Twilio's test credentials or a mock library.
- Integration tests use a Twilio webhook simulator and DynamoDB Local.
- The PS5 client UI is tested with example-based browser tests (e.g., Playwright) for button state, status light rendering, and confirmation message timing.
