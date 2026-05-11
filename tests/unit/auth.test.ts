/**
 * Unit tests for the Auth Logic shared Lambda utility (src/auth/index.ts).
 *
 * Tests cover Requirements 7.1, 7.4, 7.5:
 *  - Missing X-Console-ID header → 403
 *  - Unauthorized console ID → 403
 *  - Revoked console ID → 403 (even if also in authorized list)
 *  - Authorized, non-revoked console ID → authorized: true
 */

import { authorize, AuthOutcome } from "../../src/auth";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Build a headers map with the given console ID (or omit the header). */
function headers(consoleId?: string): Record<string, string | undefined> {
  if (consoleId === undefined) return {};
  return { "X-Console-ID": consoleId };
}

/** Set env vars and return a cleanup function. */
function withEnv(
  authorized: string,
  revoked?: string
): () => void {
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

// ── Missing header ────────────────────────────────────────────────────────────

describe("authorize — missing X-Console-ID header", () => {
  let cleanup: () => void;

  beforeEach(() => {
    cleanup = withEnv("console-abc");
  });

  afterEach(() => cleanup());

  it("returns 403 when headers object is empty", () => {
    const result = authorize({});
    expect(result.authorized).toBe(false);
    if (!result.authorized) {
      expect(result.statusCode).toBe(403);
      expect(result.body).toEqual({ error: "Unauthorized" });
    }
  });

  it("returns 403 when headers is null", () => {
    const result = authorize(null);
    expect(result.authorized).toBe(false);
  });

  it("returns 403 when headers is undefined", () => {
    const result = authorize(undefined);
    expect(result.authorized).toBe(false);
  });

  it("returns 403 when X-Console-ID value is an empty string", () => {
    const result = authorize({ "X-Console-ID": "" });
    expect(result.authorized).toBe(false);
  });

  it("returns 403 when X-Console-ID value is whitespace only", () => {
    const result = authorize({ "X-Console-ID": "   " });
    expect(result.authorized).toBe(false);
  });
});

// ── Unauthorized console ID ───────────────────────────────────────────────────

describe("authorize — unauthorized console ID (Req 7.4)", () => {
  let cleanup: () => void;

  beforeEach(() => {
    cleanup = withEnv("console-abc, console-def");
  });

  afterEach(() => cleanup());

  it("returns 403 for an ID not in the authorized list", () => {
    const result = authorize(headers("console-xyz"));
    expect(result.authorized).toBe(false);
    if (!result.authorized) {
      expect(result.statusCode).toBe(403);
      expect(result.body).toEqual({ error: "Unauthorized" });
    }
  });

  it("returns 403 for an empty authorized list", () => {
    const restore = withEnv("");
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(false);
    restore();
  });

  it("returns 403 when AUTHORIZED_CONSOLE_IDS env var is not set", () => {
    delete process.env.AUTHORIZED_CONSOLE_IDS;
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(false);
  });
});

// ── Authorized console ID ─────────────────────────────────────────────────────

describe("authorize — authorized console ID (Req 7.1, 7.4)", () => {
  let cleanup: () => void;

  beforeEach(() => {
    cleanup = withEnv("console-abc, console-def");
  });

  afterEach(() => cleanup());

  it("returns authorized: true for a known console ID", () => {
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(true);
    if (result.authorized) {
      expect(result.consoleId).toBe("console-abc");
    }
  });

  it("returns authorized: true for the second ID in the list", () => {
    const result = authorize(headers("console-def"));
    expect(result.authorized).toBe(true);
  });

  it("handles extra whitespace around IDs in the env var", () => {
    const restore = withEnv("  console-abc  ,  console-def  ");
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(true);
    restore();
  });

  it("accepts the header with lowercase key (API Gateway normalisation)", () => {
    const result = authorize({ "x-console-id": "console-abc" });
    expect(result.authorized).toBe(true);
  });

  it("accepts the header with mixed-case key", () => {
    const result = authorize({ "X-Console-Id": "console-abc" });
    expect(result.authorized).toBe(true);
  });
});

// ── Revoked console ID ────────────────────────────────────────────────────────

describe("authorize — revoked console ID (Req 7.5)", () => {
  let cleanup: () => void;

  beforeEach(() => {
    // console-abc is both authorized AND revoked — revocation must win
    cleanup = withEnv("console-abc, console-def", "console-abc");
  });

  afterEach(() => cleanup());

  it("returns 403 for a revoked ID even if it is also in the authorized list", () => {
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(false);
    if (!result.authorized) {
      expect(result.statusCode).toBe(403);
      expect(result.body).toEqual({ error: "Unauthorized" });
    }
  });

  it("returns 403 for a revoked ID that is not in the authorized list", () => {
    const restore = withEnv("console-def", "console-xyz");
    const result = authorize(headers("console-xyz"));
    expect(result.authorized).toBe(false);
    restore();
  });

  it("allows a non-revoked ID when SESSION_REVOKED_IDS is set", () => {
    // console-def is authorized and NOT revoked
    const result = authorize(headers("console-def"));
    expect(result.authorized).toBe(true);
  });

  it("handles extra whitespace in SESSION_REVOKED_IDS", () => {
    const restore = withEnv("console-abc, console-def", "  console-abc  ");
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(false);
    restore();
  });

  it("returns authorized when SESSION_REVOKED_IDS is empty string", () => {
    const restore = withEnv("console-abc", "");
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(true);
    restore();
  });

  it("returns authorized when SESSION_REVOKED_IDS is not set", () => {
    // cleanup already deletes SESSION_REVOKED_IDS, but let's be explicit
    delete process.env.SESSION_REVOKED_IDS;
    const restore = withEnv("console-abc");
    const result = authorize(headers("console-abc"));
    expect(result.authorized).toBe(true);
    restore();
  });
});
