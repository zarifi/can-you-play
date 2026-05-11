/**
 * Property-Based Tests for Auth Logic — src/auth/index.ts
 *
 * Feature: ps5-can-you-play-app
 * Property 5: Unauthorized console IDs are always rejected
 *
 * **Validates: Requirements 7.1, 7.4**
 *
 * For any request carrying a console ID that is not in the AUTHORIZED_CONSOLE_IDS
 * list, the Auth Logic SHALL return a 403 response, regardless of the endpoint
 * or payload content.
 */

import * as fc from "fast-check";
import { authorize } from "../../src/auth";

// ── Fixed authorized IDs used throughout this test suite ─────────────────────
const AUTHORIZED_IDS = ["console-abc", "console-def"];
const AUTHORIZED_ENV = AUTHORIZED_IDS.join(",");

/** Set env vars and return a cleanup function. */
function withEnv(authorized: string, revoked?: string): () => void {
  const prevAuth = process.env.AUTHORIZED_CONSOLE_IDS;
  const prevRevoked = process.env.SESSION_REVOKED_IDS;

  process.env.AUTHORIZED_CONSOLE_IDS = authorized;
  if (revoked !== undefined) {
    process.env.SESSION_REVOKED_IDS = revoked;
  } else {
    delete process.env.SESSION_REVOKED_IDS;
  }

  return () => {
    if (prevAuth === undefined) delete process.env.AUTHORIZED_CONSOLE_IDS;
    else process.env.AUTHORIZED_CONSOLE_IDS = prevAuth;

    if (prevRevoked === undefined) delete process.env.SESSION_REVOKED_IDS;
    else process.env.SESSION_REVOKED_IDS = prevRevoked;
  };
}

// ── Property 5: Unauthorized console IDs are always rejected ─────────────────

describe(
  "Property 5: Unauthorized console IDs are always rejected — Validates: Requirements 7.1, 7.4",
  () => {
    let cleanup: () => void;

    beforeEach(() => {
      cleanup = withEnv(AUTHORIZED_ENV);
    });

    afterEach(() => cleanup());

    it(
      "returns authorized=false and statusCode=403 for any console ID not in the authorized list",
      () => {
        fc.assert(
          fc.property(
            // Generate arbitrary strings, filtering out any that match an authorized ID
            // (after trimming, since authorize() trims the header value)
            fc
              .string()
              .filter(
                (id) => !AUTHORIZED_IDS.includes(id.trim()) && id.trim() !== ""
              ),
            (unauthorizedId) => {
              const result = authorize({ "X-Console-ID": unauthorizedId });

              // The result must be a rejection
              expect(result.authorized).toBe(false);

              if (!result.authorized) {
                expect(result.statusCode).toBe(403);
                expect(result.body).toEqual({ error: "Unauthorized" });
              }
            }
          ),
          { numRuns: 100 }
        );
      }
    );

    it(
      "returns 403 for empty string console ID (no header value)",
      () => {
        const result = authorize({ "X-Console-ID": "" });
        expect(result.authorized).toBe(false);
        if (!result.authorized) {
          expect(result.statusCode).toBe(403);
        }
      }
    );

    it(
      "returns 403 for whitespace-only console ID",
      () => {
        fc.assert(
          fc.property(
            // Generate strings that are non-empty but consist only of whitespace
            fc
              .string({ minLength: 1, maxLength: 20 })
              .filter((s) => s.trim() === ""),
            (whitespaceId) => {
              const result = authorize({ "X-Console-ID": whitespaceId });
              expect(result.authorized).toBe(false);
              if (!result.authorized) {
                expect(result.statusCode).toBe(403);
              }
            }
          ),
          { numRuns: 100 }
        );
      }
    );
  }
);
