/**
 * POST /api/request Lambda Handler
 *
 * Accepts a Play_Request from the PS5 client, validates the console identity,
 * checks for an in-flight request, and dispatches a WhatsApp notification to
 * the uncle via the Notification Dispatcher.
 *
 * Implements Requirements 3.1, 3.3, 3.4, 3.5.
 */

import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { authorize } from "../auth";
import { getState } from "../state";
import { dispatch } from "../dispatcher";

// ── Lambda Handler ───────────────────────────────────────────────────────────

/**
 * AWS Lambda handler for POST /api/request.
 *
 * Flow:
 *  1. Validate the X-Console-ID header via the shared auth utility.
 *  2. Read the current session state from DynamoDB.
 *  3. If state is "pending", return in_flight conflict without dispatching.
 *  4. Generate a UUID for the new Play_Request.
 *  5. Call the Notification Dispatcher.
 *  6. Return success or error based on the dispatch result.
 */
export async function handler(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    // ── 1. Auth ──────────────────────────────────────────────────────────────
    const authOutcome = authorize(event.headers);

    if (!authOutcome.authorized) {
      return {
        statusCode: authOutcome.statusCode,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authOutcome.body),
      };
    }

    // ── 2. Check current state ───────────────────────────────────────────────
    const currentState = await getState();

    // ── 3. In-flight guard — do not dispatch if a request is already pending ─
    if (currentState.state === "pending") {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "in_flight",
          message: "A request is already pending.",
        }),
      };
    }

    // ── 4. Generate a UUID for this Play_Request ─────────────────────────────
    const requestId = crypto.randomUUID();

    // ── 5. Dispatch the notification ─────────────────────────────────────────
    const result = await dispatch(requestId);

    // ── 6. Return result ─────────────────────────────────────────────────────
    if (result.success) {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "sent", requestId }),
      };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "error",
        message: "Notification could not be sent.",
      }),
    };
  } catch (err) {
    // ── Unexpected error ─────────────────────────────────────────────────────
    console.error("Unexpected error in POST /api/request:", err);
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "error",
        message: "Internal server error.",
      }),
    };
  }
}
