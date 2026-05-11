// eslint-disable-next-line @typescript-eslint/no-require-imports
const DynamoDbLocal = require("dynamodb-local") as {
  stop: (port: number) => void;
};

/**
 * Jest globalTeardown — stops the DynamoDB Local process that was started
 * by dynamodb-setup.ts.
 */
export default async function teardown(): Promise<void> {
  const port = (global as Record<string, unknown>).__DYNAMODB_LOCAL_PORT__ as number | undefined;

  if (port !== undefined) {
    DynamoDbLocal.stop(port);
    console.log(`[dynamodb-teardown] DynamoDB Local stopped (port ${port})`);
  } else {
    console.warn("[dynamodb-teardown] No DynamoDB Local port found in global — nothing to stop");
  }
}
