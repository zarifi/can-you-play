/**
 * Notification Dispatcher
 *
 * Orchestrates sending the Play_Request WhatsApp message to the uncle,
 * with per-attempt 60-second timeouts and up to 3 retries (20-second
 * intervals between attempts).
 *
 * Implements Requirements 3.1, 3.2, 4.2, 4.3.
 */

import { sendWhatsApp } from "./whatsapp";
import { setState, resetState } from "../state";
import { SessionState } from "../types";

// ── Constants ────────────────────────────────────────────────────────────────

/**
 * The exact message body sent to the uncle on every attempt.
 * This value is invariant — it MUST NOT be parameterised or modified.
 * Exported so property tests can reference it directly (Property 8).
 */
export const PLAY_REQUEST_MESSAGE = "Dae Mohammad can you play?" as const;

/** Maximum number of total send attempts (1 initial + up to 2 retries = 3). */
const MAX_ATTEMPTS = 3;

/** Per-attempt timeout in milliseconds (60 seconds). */
const ATTEMPT_TIMEOUT_MS = 60_000;

/** Delay between failed attempts in milliseconds (20 seconds). */
const RETRY_INTERVAL_MS = 20_000;

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Returns a Promise that rejects after `ms` milliseconds with a timeout error.
 */
function timeoutAfter(ms: number): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(
      () => reject(new Error(`Dispatch attempt timed out after ${ms} ms`)),
      ms
    )
  );
}

/**
 * Returns a Promise that resolves after `ms` milliseconds.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Dispatch a Play_Request to the uncle via WhatsApp.
 *
 * Attempts delivery up to {@link MAX_ATTEMPTS} times.  Each attempt races
 * `sendWhatsApp` against a {@link ATTEMPT_TIMEOUT_MS}-millisecond timeout.
 * On success the session state is transitioned to "pending".
 * If all attempts fail the session state is reset to "unknown" and
 * `{ success: false }` is returned so the API layer can surface an error.
 *
 * @param requestId  UUID of the Play_Request being dispatched.
 * @returns          `{ success: true }` on first successful send,
 *                   `{ success: false }` after all attempts are exhausted.
 */
export async function dispatch(
  requestId: string
): Promise<{ success: boolean }> {
  const to = process.env.UNCLE_WHATSAPP_NUMBER;

  if (!to) {
    throw new Error(
      "Missing required environment variable: UNCLE_WHATSAPP_NUMBER"
    );
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      // Race the send against the per-attempt timeout.
      await Promise.race([
        sendWhatsApp(to, PLAY_REQUEST_MESSAGE),
        timeoutAfter(ATTEMPT_TIMEOUT_MS),
      ]);

      // Send succeeded — transition state to pending.
      const pendingState: SessionState = {
        pk: "SESSION",
        state: "pending",
        requestId,
        sentAt: new Date().toISOString(),
        respondedAt: null,
        responseType: null,
      };
      await setState(pendingState);

      return { success: true };
    } catch {
      // This attempt failed (Twilio error or timeout).
      if (attempt < MAX_ATTEMPTS) {
        // Wait before the next retry.
        await delay(RETRY_INTERVAL_MS);
      }
    }
  }

  // All attempts exhausted — reset state to unknown and signal failure.
  await resetState();
  return { success: false };
}
