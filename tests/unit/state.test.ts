/**
 * Unit tests for the DynamoDB state store (src/state/index.ts).
 *
 * DynamoDB calls are mocked via jest.mock so these tests run without any
 * external infrastructure (no DynamoDB Local, no AWS credentials).
 */

import {
  GetItemCommand,
  PutItemCommand,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";

// ── Shared mock send function ─────────────────────────────────────────────────
const mockSend = jest.fn();

jest.mock("@aws-sdk/client-dynamodb", () => {
  const actual = jest.requireActual("@aws-sdk/client-dynamodb");
  return {
    ...actual,
    DynamoDBClient: jest.fn().mockImplementation(() => ({
      send: mockSend,
    })),
  };
});

// Set env vars before importing the module under test
process.env.DYNAMODB_TABLE_STATE = "can-you-play-state-test";
process.env.AWS_REGION = "us-east-1";

import { getState, setState, resetState, isValidTransition } from "../../src/state";
import { SessionState } from "../../src/types";

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeGetItemResponse(state: SessionState) {
  return { Item: marshall(state, { removeUndefinedValues: true }) };
}

function makeEmptyGetItemResponse() {
  return { Item: undefined };
}

// ── isValidTransition (pure logic, no I/O) ───────────────────────────────────

describe("isValidTransition", () => {
  it("allows unknown → pending", () => {
    expect(isValidTransition("unknown", "pending")).toBe(true);
  });

  it("allows pending → affirmative", () => {
    expect(isValidTransition("pending", "affirmative")).toBe(true);
  });

  it("allows pending → negative", () => {
    expect(isValidTransition("pending", "negative")).toBe(true);
  });

  it("allows any → unknown (reset)", () => {
    const states: SessionState["state"][] = [
      "unknown",
      "pending",
      "affirmative",
      "negative",
    ];
    for (const from of states) {
      expect(isValidTransition(from, "unknown")).toBe(true);
    }
  });

  it("rejects unknown → affirmative", () => {
    expect(isValidTransition("unknown", "affirmative")).toBe(false);
  });

  it("rejects unknown → negative", () => {
    expect(isValidTransition("unknown", "negative")).toBe(false);
  });

  it("rejects affirmative → pending", () => {
    expect(isValidTransition("affirmative", "pending")).toBe(false);
  });

  it("rejects negative → pending", () => {
    expect(isValidTransition("negative", "pending")).toBe(false);
  });

  it("rejects affirmative → negative", () => {
    expect(isValidTransition("affirmative", "negative")).toBe(false);
  });

  it("rejects negative → affirmative", () => {
    expect(isValidTransition("negative", "affirmative")).toBe(false);
  });

  it("rejects pending → pending (self-loop)", () => {
    expect(isValidTransition("pending", "pending")).toBe(false);
  });
});

// ── getState ──────────────────────────────────────────────────────────────────

describe("getState", () => {
  beforeEach(() => {
    mockSend.mockReset();
  });

  it("returns default unknown state when no item exists in DynamoDB", async () => {
    mockSend.mockResolvedValueOnce(makeEmptyGetItemResponse());

    const state = await getState();

    expect(state.pk).toBe("SESSION");
    expect(state.state).toBe("unknown");
    expect(state.requestId).toBeNull();
    expect(state.sentAt).toBeNull();
    expect(state.respondedAt).toBeNull();
    expect(state.responseType).toBeNull();
  });

  it("returns the stored state when an item exists", async () => {
    const stored: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-abc",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: null,
      responseType: null,
    };
    mockSend.mockResolvedValueOnce(makeGetItemResponse(stored));

    const state = await getState();

    expect(state.state).toBe("pending");
    expect(state.requestId).toBe("req-abc");
  });

  it("sends a GetItemCommand with the SESSION partition key", async () => {
    mockSend.mockResolvedValueOnce(makeEmptyGetItemResponse());

    await getState();

    const call = mockSend.mock.calls[0][0];
    expect(call).toBeInstanceOf(GetItemCommand);
    expect(call.input.TableName).toBe("can-you-play-state-test");
  });
});

// ── setState ──────────────────────────────────────────────────────────────────

describe("setState — valid transitions", () => {
  beforeEach(() => {
    mockSend.mockReset();
  });

  it("transitions unknown → pending", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "unknown",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: null,
    };
    mockSend
      .mockResolvedValueOnce(makeGetItemResponse(current))
      .mockResolvedValueOnce({});

    const next: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-001",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: null,
      responseType: null,
    };

    await expect(setState(next)).resolves.toBeUndefined();

    const putCall = mockSend.mock.calls[1][0];
    expect(putCall).toBeInstanceOf(PutItemCommand);
  });

  it("transitions pending → affirmative", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-002",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: null,
      responseType: null,
    };
    mockSend
      .mockResolvedValueOnce(makeGetItemResponse(current))
      .mockResolvedValueOnce({});

    const next: SessionState = {
      pk: "SESSION",
      state: "affirmative",
      requestId: "req-002",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:01:00.000Z",
      responseType: "affirmative",
    };

    await expect(setState(next)).resolves.toBeUndefined();
  });

  it("transitions pending → negative", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-003",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: null,
      responseType: null,
    };
    mockSend
      .mockResolvedValueOnce(makeGetItemResponse(current))
      .mockResolvedValueOnce({});

    const next: SessionState = {
      pk: "SESSION",
      state: "negative",
      requestId: "req-003",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:02:00.000Z",
      responseType: "negative",
    };

    await expect(setState(next)).resolves.toBeUndefined();
  });

  it("transitions any → unknown (reset via setState)", async () => {
    const states: SessionState["state"][] = [
      "unknown",
      "pending",
      "affirmative",
      "negative",
    ];

    for (const fromState of states) {
      mockSend.mockReset();
      const current: SessionState = {
        pk: "SESSION",
        state: fromState,
        requestId: null,
        sentAt: null,
        respondedAt: null,
        responseType: null,
      };
      mockSend
        .mockResolvedValueOnce(makeGetItemResponse(current))
        .mockResolvedValueOnce({});

      const next: SessionState = {
        pk: "SESSION",
        state: "unknown",
        requestId: null,
        sentAt: null,
        respondedAt: null,
        responseType: null,
      };

      await expect(setState(next)).resolves.toBeUndefined();
    }
  });
});

describe("setState — invalid transitions", () => {
  beforeEach(() => {
    mockSend.mockReset();
  });

  it("throws INVALID_TRANSITION for unknown → affirmative", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "unknown",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: null,
    };
    mockSend.mockResolvedValueOnce(makeGetItemResponse(current));

    const next: SessionState = {
      pk: "SESSION",
      state: "affirmative",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: "affirmative",
    };

    await expect(setState(next)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    // PutItem should NOT have been called
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("throws INVALID_TRANSITION for unknown → negative", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "unknown",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: null,
    };
    mockSend.mockResolvedValueOnce(makeGetItemResponse(current));

    const next: SessionState = {
      pk: "SESSION",
      state: "negative",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: "negative",
    };

    await expect(setState(next)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("throws INVALID_TRANSITION for affirmative → pending", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "affirmative",
      requestId: "req-004",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:01:00.000Z",
      responseType: "affirmative",
    };
    mockSend.mockResolvedValueOnce(makeGetItemResponse(current));

    const next: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-005",
      sentAt: "2024-01-01T00:02:00.000Z",
      respondedAt: null,
      responseType: null,
    };

    await expect(setState(next)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("throws INVALID_TRANSITION for negative → pending", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "negative",
      requestId: "req-006",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: "2024-01-01T00:01:00.000Z",
      responseType: "negative",
    };
    mockSend.mockResolvedValueOnce(makeGetItemResponse(current));

    const next: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-007",
      sentAt: "2024-01-01T00:02:00.000Z",
      respondedAt: null,
      responseType: null,
    };

    await expect(setState(next)).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("throws CONCURRENT_MODIFICATION when DynamoDB conditional check fails", async () => {
    const current: SessionState = {
      pk: "SESSION",
      state: "unknown",
      requestId: null,
      sentAt: null,
      respondedAt: null,
      responseType: null,
    };
    mockSend
      .mockResolvedValueOnce(makeGetItemResponse(current))
      .mockRejectedValueOnce(
        new ConditionalCheckFailedException({
          message: "The conditional request failed",
          $metadata: {},
        })
      );

    const next: SessionState = {
      pk: "SESSION",
      state: "pending",
      requestId: "req-concurrent",
      sentAt: "2024-01-01T00:00:00.000Z",
      respondedAt: null,
      responseType: null,
    };

    await expect(setState(next)).rejects.toMatchObject({
      code: "CONCURRENT_MODIFICATION",
    });
  });
});

// ── resetState ────────────────────────────────────────────────────────────────

describe("resetState", () => {
  beforeEach(() => {
    mockSend.mockReset();
  });

  it("writes the default unknown state unconditionally", async () => {
    mockSend.mockResolvedValueOnce({});

    await resetState();

    expect(mockSend).toHaveBeenCalledTimes(1);
    const putCall = mockSend.mock.calls[0][0];
    expect(putCall).toBeInstanceOf(PutItemCommand);
    expect(putCall.input.TableName).toBe("can-you-play-state-test");
    // No ConditionExpression — unconditional write
    expect(putCall.input.ConditionExpression).toBeUndefined();
  });

  it("is idempotent — can be called multiple times", async () => {
    mockSend.mockResolvedValue({});

    await resetState();
    await resetState();

    expect(mockSend).toHaveBeenCalledTimes(2);
  });
});
