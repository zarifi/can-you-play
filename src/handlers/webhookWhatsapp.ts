/**
 * Twilio WhatsApp Webhook Handler — POST /api/webhook/whatsapp
 *
 * Receives inbound WhatsApp messages from Twilio, verifies the request
 * signature, validates the uncle's reply, and persists the updated state.
 *
 * Implements Requirements 5.1, 5.2, 5.3, 5.4, 5.5.
 *
 * NOTE: This endpoint does NOT use console auth (X-Console-ID).
 * It uses Twilio signature verification instead.
 */

import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import * as twilio from "twilio";
import { validateReply } from "../ingestion/validator";
import { getState, setState } from "../state";

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Parse an application/x-www-form-urlencoded body string into a key-value map.
 * Returns an empty object if the body is null or empty.
 */
function parseFormBody(body: string | null): Record<string, string> {
  if (!body) return {};
  const params: Record<string, string> = {};
  for (const pair of body.split("&")) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const key = decodeURIComponent(pair.slice(0, eqIdx).replace(/\+/g, " "));
    const value = decodeURIComponent(pair.slice(eqIdx + 1).replace(/\+/g, " "));
    params[key] = value;
  }
  return params;
}

/**
 * Case-insensitive header lookup for API Gateway proxy event headers.
 */
function getHeader(
  headers: Record<string, string | undefined> | null,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      return headers[key];
    }
  }
  return undefined;
}

// ── Lambda Handler ───────────────────────────────────────────────────────────

/**
 * AWS Lambda handler for POST /api/webhook/whatsapp.
 *
 * Flow:
 *  1. Verify the X-Twilio-Signature header using TWILIO_AUTH_TOKEN and WEBHOOK_URL.
 *  2. Parse the form-encoded body and extract the `Body` field.
 *  3. Load current session state from DynamoDB.
 *  4. Pass the reply text to the Response Validator.
 *  5. If the state changed, persist the updated state.
 *  6. Return HTTP 200 with an empty TwiML response.
 */
export async function handler(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  // ── 1. Twilio signature verification ──────────────────────────────────────
  const authToken = process.env.TWILIO_AUTH_TOKEN ?? "";
  const webhookUrl = process.env.WEBHOOK_URL ?? "";

  const signature = getHeader(event.headers, "x-twilio-signature") ?? "";

  // Parse the form body to pass as params to validateRequest
  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body ?? "", "base64").toString("utf-8")
    : event.body ?? "";

  const params = parseFormBody(rawBody);

  const isValid = twilio.validateRequest(authToken, signature, webhookUrl, params);

  if (!isValid) {
    return {
      statusCode: 403,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Forbidden" }),
    };
  }

  // ── 2. Extract the Body field from the Twilio payload ─────────────────────
  const replyText = params["Body"] ?? "";

  // ── 3. Load current session state ─────────────────────────────────────────
  const currentState = await getState();

  // ── 4. Validate the reply ─────────────────────────────────────────────────
  const updatedState = validateReply(replyText, currentState);

  // ── 5. Persist if state changed ───────────────────────────────────────────
  if (updatedState !== currentState) {
    await setState(updatedState);
  }

  // ── 6. Return empty TwiML response ────────────────────────────────────────
  return {
    statusCode: 200,
    headers: { "Content-Type": "text/xml" },
    body: "<Response></Response>",
  };
}
