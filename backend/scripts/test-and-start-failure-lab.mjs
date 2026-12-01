import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const npmCli = process.env.npm_execpath;

if (!npmCli) {
  console.error("Could not locate npm.");
  process.exit(1);
}

const failureLabFiles = [
  "tests/integration/failure-lab.database-latency.test.ts",
  "tests/integration/failure-lab.database-connection-drop.test.ts",
  "tests/integration/failure-lab.api-crash.test.ts",
  "tests/integration/failure-lab.consumer-crash.test.ts",
  "tests/integration/failure-lab.publisher-crash.test.ts",
  "tests/integration/failure-lab.kafka-broker-outage.test.ts",
];

const testEnv = {
  ...process.env,
  POSTGRES_DB: "ledgerlab_test",
  POSTGRES_PORT: "5433",
  APP_DB_PORT: "5433",
  ADMIN_DB_PORT: "5433",
  FAILURE_LAB_ENABLED: "false",
  KAFKA_TOPIC: "ledger.transfer-events.failure-lab.v1",
  KAFKA_CONSUMER_GROUP_ID: "ledgerlab-failure-lab-v1",
  KAFKA_CONSUMER_NAME: "ledgerlab-failure-lab-v1",
  KAFKA_BROKERS: "127.0.0.1:9092",
  KAFKA_CONSUMER_ENABLED: "false",
  OUTBOX_PUBLISHER_ENABLED: "false",
};

function runTests(label, args, env) {
  console.log(`\n========== ${label} ==========\n`);

  const result = spawnSync(
    process.execPath,
    [npmCli, "run", "test:ci", "--", ...args],
    {
      cwd: process.cwd(),
      env,
      stdio: "inherit",
    }
  );

  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }

  if (result.status !== 0) {
    console.error(`\n${label} failed. Stopping the test runner.`);
    process.exit(result.status ?? 1);
  }
}

// 1. Run ordinary tests without the six Failure Lab scenarios.
const ordinaryArgs = failureLabFiles.flatMap((file) => [
  "--exclude",
  file,
]);

runTests("ORDINARY TEST SUITE", ordinaryArgs, testEnv);

// 2. Run PostgreSQL proxy scenarios individually.
const proxyEnv = {
  ...testEnv,
  APP_DB_PORT: "15433",
  ADMIN_DB_PORT: "5433",
  FAILURE_LAB_ENABLED: "true",
};

runTests(
  "FAILURE LAB: DATABASE LATENCY",
  [failureLabFiles[0]],
  proxyEnv
);

runTests(
  "FAILURE LAB: DATABASE CONNECTION DROP",
  [failureLabFiles[1]],
  proxyEnv
);

// 3. Run process-crash scenarios using the direct PostgreSQL connection.
const processCrashEnv = {
  ...testEnv,
  APP_DB_PORT: "5433",
  ADMIN_DB_PORT: "5433",
  FAILURE_LAB_ENABLED: "true",
};

runTests(
  "FAILURE LAB: API CRASH",
  [failureLabFiles[2]],
  processCrashEnv
);

runTests(
  "FAILURE LAB: CONSUMER CRASH",
  [failureLabFiles[3]],
  processCrashEnv
);

runTests(
  "FAILURE LAB: PUBLISHER CRASH",
  [failureLabFiles[4]],
  processCrashEnv
);

// 4. Actual Kafka broker outage must run last.
runTests(
  "FAILURE LAB: KAFKA BROKER OUTAGE",
  [failureLabFiles[5]],
  processCrashEnv
);

// 5. Reset the Failure Lab Kafka topic after the tests.
console.log("\nResetting the Failure Lab Kafka topic...\n");

const deleteTopic = spawnSync(
  "docker",
  [
    "exec",
    "ledgerlab-kafka",
    "/opt/kafka/bin/kafka-topics.sh",
    "--bootstrap-server",
    "localhost:9092",
    "--delete",
    "--topic",
    "ledger.transfer-events.failure-lab.v1",
  ],
  { stdio: "inherit" }
);

if (deleteTopic.status !== 0) {
  console.error("Could not delete the Failure Lab topic.");
  process.exit(1);
}

await delay(3000);

const createTopic = spawnSync(
  "docker",
  [
    "exec",
    "ledgerlab-kafka",
    "/opt/kafka/bin/kafka-topics.sh",
    "--bootstrap-server",
    "localhost:9092",
    "--create",
    "--topic",
    "ledger.transfer-events.failure-lab.v1",
    "--partitions",
    "3",
    "--replication-factor",
    "1",
    "--config",
    "min.insync.replicas=1",
    "--config",
    "cleanup.policy=delete",
    "--config",
    "retention.ms=604800000",
  ],
  { stdio: "inherit" }
);

if (createTopic.status !== 0) {
  console.error("Could not recreate the Failure Lab topic.");
  process.exit(1);
}

console.log("Failure Lab topic is clean and ready.");

// 6. Start the Failure Lab server only after every test passes.
console.log("\nAll tests passed. Starting Failure Lab...\n");

const failureLabEnv = {
  ...process.env,
  POSTGRES_DB: "ledgerlab_test",
  POSTGRES_PORT: "15433",
  APP_DB_PORT: "15433",
  ADMIN_DB_PORT: "5433",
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
