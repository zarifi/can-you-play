import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  globalSetup: "./tests/setup/dynamodb-setup.ts",
  globalTeardown: "./tests/setup/dynamodb-teardown.ts",
  testMatch: ["**/tests/**/*.test.ts"],
  collectCoverage: true,
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov"],
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: {
          // Tests live outside rootDir, so relax that constraint for ts-jest
          rootDir: ".",
        },
      },
    ],
  },
};

export default config;
