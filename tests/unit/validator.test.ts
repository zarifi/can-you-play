/**
 * Unit tests for the Response Validator (src/ingestion/validator.ts).
 *
 * Tests cover Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 6.6.
 */

import { validateReply } from "../../src/ingestion/validator";
import { SessionState } from "../../src/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** A minimal pending session state for use in tests. */
function pendingState(overrides: Partial<SessionState> = {}): SessionState {
  return {
    pk: "SESSION",
    state: "pending",
    requestId: "req-001",
    sentAt: "2024-01-01T00:00:00.000Z",
    respondedAt: null,
    responseType: null,
    ...overrides,
  };
}

// ── Req 5.1: "yes" (case-insensitive) → affirmative ──────────────────────────

describe('validateReply — "yes" reply (Req 5.1, 6.6)', () => {
  const yesVariants = ["yes", "YES", "Yes", "yEs", "YeS", "yES", "YEs", "YES"];

  for (const variant of yesVariants) {
    it(`records affirmative for "${variant}"`, () => {
      const result = validateReply(variant, pendingState());
      expect(result.state).toBe("affirmative");
      expect(result.responseType).toBe("affirmative");
    });
  }

  it("sets respondedAt to a valid ISO 8601 timestamp", () => {
    const before = new Date().toISOString();
    const result = validateReply("yes", pendingState());
    const after = new Date().toISOString();

    expect(result.respondedAt).not.toBeNull();
    expect(result.respondedAt! >= before).toBe(true);
    expect(result.respondedAt! <= after).toBe(true);
  });

  it("preserves other fields from the current state", () => {
    const current = pendingState({ requestId: "req-xyz", sentAt: "2024-06-01T12:00:00.000Z" });
    const result = validateReply("yes", current);
    expect(result.pk).toBe("SESSION");
    expect(result.requestId).toBe("req-xyz");
    expect(result.sentAt).toBe("2024-06-01T12:00:00.000Z");
  });

  it("trims surrounding whitespace before matching", () => {
    const result = validateReply("  yes  ", pendingState());
    expect(result.state).toBe("affirmative");
  });
});

// ── Req 5.2: "no" (case-insensitive) → negative ───────────────────────────────

describe('validateReply — "no" reply (Req 5.2, 6.6)', () => {
  const noVariants = ["no", "NO", "No", "nO"];

  for (const variant of noVariants) {
    it(`records negative for "${variant}"`, () => {
      const result = validateReply(variant, pendingState());
      expect(result.state).toBe("negative");
      expect(result.responseType).toBe("negative");
    });
  }

  it("sets respondedAt to a valid ISO 8601 timestamp", () => {
    const before = new Date().toISOString();
    const result = validateReply("no", pendingState());
    const after = new Date().toISOString();

    expect(result.respondedAt).not.toBeNull();
    expect(result.respondedAt! >= before).toBe(true);
    expect(result.respondedAt! <= after).toBe(true);
  });

  it("preserves other fields from the current state", () => {
    const current = pendingState({ requestId: "req-abc", sentAt: "2024-03-15T08:30:00.000Z" });
    const result = validateReply("no", current);
    expect(result.pk).toBe("SESSION");
    expect(result.requestId).toBe("req-abc");
    expect(result.sentAt).toBe("2024-03-15T08:30:00.000Z");
  });

  it("trims surrounding whitespace before matching", () => {
    const result = validateReply("  no  ", pendingState());
    expect(result.state).toBe("negative");
  });
});

// ── Req 5.3: invalid reply → state unchanged ─────────────────────────────────

describe("validateReply — invalid reply discarded (Req 5.3)", () => {
  const invalidReplies = [
    "maybe",
    "yep",
    "nope",
    "sure",
    "",
    " ",
    "yes please",
    "no thanks",
    "1",
    "y",
    "n",
    "ok",
  ];

  for (const reply of invalidReplies) {
    it(`discards "${reply}" and leaves state unchanged`, () => {
      const current = pendingState();
      const result = validateReply(reply, current);
      expect(result).toBe(current); // same reference — no new object created
    });
  }
});

// ── Req 5.4: no active request → discard ─────────────────────────────────────

describe("validateReply — no active request (Req 5.4)", () => {
  it('discards reply when state is "unknown"', () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "unknown",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: null,
    };
    const result = validateReply("yes", current);
    expect(result).toBe(current);
  });
});

// ── Req 5.5: duplicate reply → discard ───────────────────────────────────────

describe("validateReply — duplicate reply discarded (Req 5.5)", () => {
  it('discards "yes" when state is already "affirmative"', () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "affirmative",
      requestId: "req-001",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:01:00.000Z",
      responseType: "affirmative",
    };
    const result = validateReply("yes", current);
    expect(result).toBe(current);
  });

  it('discards "no" when state is already "negative"', () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "negative",
      requestId: "req-002",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:02:00.000Z",
      responseType: "negative",
    };
    const result = validateReply("no", current);
    expect(result).toBe(current);
  });

  it('discards "yes" when state is already "negative"', () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "negative",
      requestId: "req-003",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:03:00.000Z",
      responseType: "negative",
    };
    const result = validateReply("yes", current);
    expect(result).toBe(current);
  });
});

// ── Req 6.6: responseType field ───────────────────────────────────────────────

describe("validateReply — responseType field (Req 6.6)", () => {
  it('sets responseType to "affirmative" on yes reply', () => {
    const result = validateReply("yes", pendingState());
    expect(result.responseType).toBe("affirmative");
  });

  it('sets responseType to "negative" on no reply', () => {
    const result = validateReply("no", pendingState());
    expect(result.responseType).toBe("negative");
  });

  it("does not set responseType on invalid reply", () => {
    const current = pendingState();
    const result = validateReply("maybe", current);
    expect(result.responseType).toBeNull();
  });

  it("does not set responseType when state is not pending", () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "unknown",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: null,
    };
    const result = validateReply("yes", current);
    expect(result.responseType).toBeNull();
  });
});
