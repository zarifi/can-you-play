import {
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { SessionState } from "../types";

// ── DynamoDB client ──────────────────────────────────────────────────────────

/**
 * Build a DynamoDB client.  When running locally (e.g. DynamoDB Local via
 * Jest globalSetup) the DYNAMODB_ENDPOINT env var points to the local JAR.
 */
function createClient(): DynamoDBClient {
  const endpoint = process.env.DYNAMODB_ENDPOINT;
  if (endpoint) {
    return new DynamoDBClient({
      endpoint,
      region: process.env.AWS_REGION ?? "us-east-1",
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "local",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "local",
      },
    });
  }
  return new DynamoDBClient({});
}

const client = createClient();

// ── Constants ────────────────────────────────────────────────────────────────

const TABLE_NAME =
  process.env.DYNAMODB_TABLE_STATE ?? "can-you-play-state";

/** The single partition-key value used for the active session item. */
const SESSION_PK = "SESSION" as const;

/** The default (initial) state returned when no item exists in DynamoDB. */
const DEFAULT_STATE: SessionState = {
  pk: SESSION_PK,
  state: "unknown",
  requestId: null,
  sentAt: null,
  respondedAt: null,
  responseType: null,
};

// ── Valid state transitions ──────────────────────────────────────────────────

/**
 * Allowed transitions expressed as `"from:to"` strings.
 * `"*:unknown"` represents the "any → unknown" reset transition.
 */
const VALID_TRANSITIONS: ReadonlySet<string> = new Set([
  "unknown:pending",
  "pending:affirmative",
  "pending:negative",
  // "any → unknown" is handled separately in setState / resetState
]);

/**
 * Returns true when the transition from `from` to `to` is permitted by the
 * state machine defined in the design document.
 */
export function isValidTransition(
  from: SessionState["state"],
  to: SessionState["state"]
): boolean {
  if (to === "unknown") {
    // any → unknown is always allowed (reset)
    return true;
  }
  return VALID_TRANSITIONS.has(`${from}:${to}`);
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Retrieve the current session state from DynamoDB.
 * Returns the default "unknown" state when no item exists yet.
 */
export async function getState(): Promise<SessionState> {
  const result = await client.send(
    new GetItemCommand({
      TableName: TABLE_NAME,
      Key: marshall({ pk: SESSION_PK }),
    })
  );

  if (!result.Item) {
    return { ...DEFAULT_STATE };
  }

  return unmarshall(result.Item) as SessionState;
}

/**
 * Persist a new session state to DynamoDB, enforcing valid state transitions.
 *
 * @throws {Error} with code `"INVALID_TRANSITION"` when the requested
 *   transition is not permitted by the state machine.
 * @throws {Error} with code `"CONCURRENT_MODIFICATION"` when a DynamoDB
 *   conditional check fails (another Lambda updated the item concurrently).
 */
export async function setState(next: SessionState): Promise<void> {
  const current = await getState();

  if (!isValidTransition(current.state, next.state)) {
    const err = new Error(
      `Invalid state transition: ${current.state} → ${next.state}`
    );
    (err as NodeJS.ErrnoException).code = "INVALID_TRANSITION";
    throw err;
  }

  try {
    await client.send(
      new PutItemCommand({
        TableName: TABLE_NAME,
        Item: marshall(next, { removeUndefinedValues: true }),
        // Optimistic concurrency: only write if the current state in DynamoDB
        // still matches what we read above.
        ConditionExpression:
          "attribute_not_exists(pk) OR #s = :expectedState",
        ExpressionAttributeNames: { "#s": "state" },
        ExpressionAttributeValues: marshall({
          ":expectedState": current.state,
        }),
      })
    );
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) {
      const concurrentErr = new Error(
        "State was modified concurrently; please retry."
      );
      (concurrentErr as NodeJS.ErrnoException).code = "CONCURRENT_MODIFICATION";
      throw concurrentErr;
    }
    throw err;
  }
}

/**
 * Reset the session to the initial "unknown" state.
 * This is the "any → unknown" transition and is always permitted.
 */
export async function resetState(): Promise<void> {
  await client.send(
    new PutItemCommand({
      TableName: TABLE_NAME,
      Item: marshall({ ...DEFAULT_STATE }, { removeUndefinedValues: true }),
    })
  );
}
