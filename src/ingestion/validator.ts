/**
 * Response Validator — src/ingestion/validator.ts
 *
 * Pure function that validates the Uncle's WhatsApp reply and transitions
 * the session state accordingly.
 *
 * Implements Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 6.6.
 *
 * Design pseudocode (from design.md §4 Response Validator):
 *
 *   function validateReply(text, currentState):
 *     if currentState != "pending":
 *       discard (no active request or already answered)
 *       return
 *     normalized = text.trim().toLowerCase()
 *     if normalized == "yes":
 *       record affirmative
 *     else if normalized == "no":
 *       record negative
 *     else:
 *       discard (invalid reply)
 */

import { SessionState } from "../types";

/**
 * Validate the Uncle's reply text against the current session state and
 * return the (possibly updated) session state.
 *
 * Rules:
 *  - If `currentState.state !== "pending"`, the reply is discarded and the
 *    original state is returned unchanged (covers Req 5.4 and 5.5).
 *  - If the normalised text is "yes", the state transitions to "affirmative"
 *    with `responseType` set to "affirmative" and `respondedAt` set to now
 *    (Req 5.1, 6.6).
 *  - If the normalised text is "no", the state transitions to "negative"
 *    with `responseType` set to "negative" and `respondedAt` set to now
 *    (Req 5.2, 6.6).
 *  - Any other text is discarded and the original state is returned unchanged
 *    (Req 5.3).
 *
 * This is a pure function — it does not read from or write to DynamoDB.
 * The caller is responsible for persisting the returned state.
 *
 * @param text          The raw reply text received from the Uncle.
 * @param currentState  The current session state read from the state store.
 * @returns             The updated (or unchanged) session state.
 */
export function validateReply(
  text: string,
  currentState: SessionState
): SessionState {
  // Req 5.4 / 5.5: discard if not pending
  if (currentState.state !== "pending") {
    return currentState;
  }

  const normalized = text.trim().toLowerCase();

  if (normalized === "yes") {
    // Req 5.1, 6.6: record affirmative
    return {
      ...currentState,
      state: "affirmative",
      responseType: "affirmative",
      respondedAt: new Date().toISOString(),
    };
  }

  if (normalized === "no") {
    // Req 5.2, 6.6: record negative
    return {
      ...currentState,
      state: "negative",
      responseType: "negative",
      respondedAt: new Date().toISOString(),
    };
  }

  // Req 5.3: discard invalid reply
  return currentState;
}
