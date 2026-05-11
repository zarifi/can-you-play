/**
 * GET /api/status Lambda Handler
 *
 * Returns the current session state to the PS5 client so it can render
 * the correct Status_Light state.
 *
 * Implements Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6.
 *
 * The server always returns the raw recorded state. Expiry rendering
 * (Requirement 6.7) is performed client-side using the `respondedAt`
 * timestamp included in the response.
 */

import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { authorize } from "../auth";
import { getState } from "../state";

// ── Lambda Handler ───────────────────────────────────────────────────────────

/**
 * AWS Lambda handler for GET /api/status.
 *
 * Flow:
 *  1. Validate the X-Console-ID header via the shared auth module.
 *  2. Read the current SessionState from DynamoDB.
 *  3. Return HTTP 200 with state, requestId, updatedAt, respondedAt, and
 *     responseType (Req 6.6).
 *  4. On unexpected error, return HTTP 500.
 */
export async function handler(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    // ── 1. Auth ──────────────────────────────────────────────────────────────
    const auth = authorize(event.headers);
    if (!auth.authorized) {
      return {
        statusCode: auth.statusCode,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(auth.body),
      };
    }

    // ── 2. Read current session state ────────────────────────────────────────
    const session = await getState();

    // ── 3. Return status response ────────────────────────────────────────────
    // `updatedAt` maps to `sentAt` (when the Play_Request was dispatched).
    // `respondedAt` is included so the client can apply the 10-minute expiry
    // check locally (Req 6.7).
    // `responseType` is included per Req 6.6.
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        state: session.state,
        requestId: session.requestId,
        updatedAt: session.sentAt,
        respondedAt: session.respondedAt,
        responseType: session.responseType,
      }),
    };
  } catch (err) {
    // ── 4. Unexpected error ──────────────────────────────────────────────────
    console.error("GET /api/status unexpected error:", err);
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Internal server error." }),
    };
  }
}
