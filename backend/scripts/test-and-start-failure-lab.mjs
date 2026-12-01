import { spawn, spawnSync } from "node:child_process";

const npmCli = process.env.npm_execpath;

if (!npmCli) {
  console.error("Could not locate npm.");
  process.exit(1);
}

const testEnv = {
  ...process.env,
  POSTGRES_DB: "ledgerlab_test",
  KAFKA_TOPIC: "ledger.transfer-events.failure-lab.v1",
  KAFKA_CONSUMER_GROUP_ID: "ledgerlab-failure-lab-v1",
  KAFKA_CONSUMER_NAME: "failure-lab-v1",
  KAFKA_CONSUMER_ENABLED: "false",
  OUTBOX_PUBLISHER_ENABLED: "false",
};

console.log("\nRunning LedgerLab tests...\n");

const result = spawnSync(
  process.execPath,
  [npmCli, "run", "test:ci"],
  {
    cwd: process.cwd(),
    env: testEnv,
    stdio: "inherit",
  }
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

if (result.status !== 0) {
  console.error("\nTests failed. Failure Lab will not start.");
  process.exit(result.status ?? 1);
}

console.log("\nAll tests passed. Starting Failure Lab...\n");

const failureLabEnv = {
  ...process.env,
  POSTGRES_DB: "ledgerlab_test",
  POSTGRES_PORT: "15433",
  PORT: "3001",
  KAFKA_BROKERS: "127.0.0.1:19092",
  KAFKA_TOPIC: "ledger.transfer-events.failure-lab.v1",
  KAFKA_CONSUMER_GROUP_ID: "ledgerlab-failure-lab-v1",
  KAFKA_CONSUMER_NAME: "failure-lab-v1",
  KAFKA_CONSUMER_ENABLED: "true",
  OUTBOX_PUBLISHER_ENABLED: "true",
  FAILURE_LAB_ENABLED: "true",
};

const server = spawn(
  process.execPath,
  [npmCli, "run", "dev"],
  {
    cwd: process.cwd(),
    env: failureLabEnv,
    stdio: "inherit",
  }
);

server.on("error", (error) => {
  console.error("Failure Lab startup error:", error);
  process.exit(1);
});

server.on("exit", (code) => {
  process.exit(code ?? 0);
});