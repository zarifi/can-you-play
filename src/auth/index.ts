/**
 * Auth Logic — shared Lambda utility
 *
 * Validates the `X-Console-ID` header against the `AUTHORIZED_CONSOLE_IDS`
 * and `SESSION_REVOKED_IDS` environment variables.
 *
 * Implements Requirements 7.1, 7.4, 7.5.
 */

export interface AuthResult {
  authorized: true;
  consoleId: string;
}

export interface AuthFailure {
  authorized: false;
  statusCode: 403;
  body: { error: "Unauthorized" };
}

export type AuthOutcome = AuthResult | AuthFailure;

/** The standard 403 rejection payload. */
const UNAUTHORIZED: AuthFailure = {
  authorized: false,
  statusCode: 403,
  body: { error: "Unauthorized" },
};

/**
 * Parse a comma-separated environment variable into a trimmed, non-empty
 * array of strings.  Returns an empty array when the variable is absent or
 * blank.
 */
function parseEnvList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Validate the `X-Console-ID` header value against the configured allow-list
 * and revocation list.
 *
 * Call this at the top of every Lambda handler.  When `authorized` is `false`,
 * return the `statusCode` and `body` directly to API Gateway.
 *
 * Checks (in order):
 *  1. Header present — reject with 403 if missing.
 *  2. Not revoked   — reject with 403 if the ID appears in SESSION_REVOKED_IDS
 *                     (revocation takes priority over authorization).
 *  3. Authorized    — reject with 403 if the ID is not in AUTHORIZED_CONSOLE_IDS.
 *
 * @param headers  A map of HTTP headers (keys are case-insensitive strings).
 *                 Accepts the raw `event.headers` object from an API Gateway
 *                 Lambda proxy integration.
 */
export function authorize(
  headers: Record<string, string | undefined> | null | undefined
): AuthOutcome {
  // ── 1. Extract X-Console-ID (case-insensitive header lookup) ──────────────
  const consoleId = getHeader(headers, "x-console-id");

  if (!consoleId) {
    return UNAUTHORIZED;
  }

  // ── 2. Check revocation list (takes priority) ─────────────────────────────
  const revokedIds = parseEnvList(process.env.SESSION_REVOKED_IDS);
  if (revokedIds.includes(consoleId)) {
    return UNAUTHORIZED;
  }

  // ── 3. Check authorized list ──────────────────────────────────────────────
  const authorizedIds = parseEnvList(process.env.AUTHORIZED_CONSOLE_IDS);
  if (!authorizedIds.includes(consoleId)) {
    return UNAUTHORIZED;
  }

  return { authorized: true, consoleId };
}

/**
 * Case-insensitive header lookup.
 * API Gateway may deliver headers with lowercase keys; this handles both.
 */
function getHeader(
  headers: Record<string, string | undefined> | null | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;

  // Try exact key first, then lowercase key
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      const value = headers[key];
      return value && value.trim() !== "" ? value.trim() : undefined;
    }
  }
  return undefined;
}
