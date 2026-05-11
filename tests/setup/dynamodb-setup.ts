// eslint-disable-next-line @typescript-eslint/no-require-imports
const DynamoDbLocal = require("dynamodb-local") as {
  launch: (port: number, dbPath: string | null, additionalArgs?: string[]) => Promise<unknown>;
  stop: (port: number) => void;
};

/**
 * Jest globalSetup — starts DynamoDB Local in-memory on port 8001.
 * Port 8001 avoids conflicts with any manually-run DynamoDB Local on 8000.
 *
 * The port is stored on `global.__DYNAMODB_LOCAL_PORT__` so the teardown
 * module can stop it cleanly.
 *
 * NOTE: The `dynamodb-local` package downloads the DynamoDB Local JAR on
 * first run (requires Java 8+ and internet access). Subsequent runs reuse
 * the cached JAR from the OS temp directory.
 */
export default async function setup(): Promise<void> {
  const port = 8001;

  try {
    // null dbPath → in-memory mode (no data persisted to disk)
    await DynamoDbLocal.launch(port, null, ["-sharedDb"]);

    // Store the port for teardown
    (global as Record<string, unknown>).__DYNAMODB_LOCAL_PORT__ = port;

    console.log(`[dynamodb-setup] DynamoDB Local started on port ${port}`);
  } catch (err) {
    // DynamoDB Local may fail to start (e.g. incompatible Java version).
    // Unit tests that mock DynamoDB can still run; only integration tests
    // that require a real DynamoDB Local instance will fail.
    console.warn(
      `[dynamodb-setup] DynamoDB Local failed to start (integration tests will be skipped): ${(err as Error).message}`
    );
  }
}
