
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const scenarios = {
  "database-latency": {
    testFile: "tests/integration/failure-lab.database-latency.test.ts",
    reportFile: "database-latency.html",
    connection: "proxy",
  },
  "database-connection-drop": {
    testFile: "tests/integration/failure-lab.database-connection-drop.test.ts",
    reportFile: "database-connection-drop.html",
    connection: "proxy",
  },
  "api-crash": {
    testFile: "tests/integration/failure-lab.api-crash.test.ts",
    reportFile: "api-crash.html",
    connection: "direct",
  },
  "consumer-crash": {
    testFile: "tests/integration/failure-lab.consumer-crash.test.ts",
    reportFile: "consumer-crash.html",
    connection: "direct",
  },
  "publisher-crash": {
    testFile: "tests/integration/failure-lab.publisher-crash.test.ts",
    reportFile: "publisher-crash.html",
    connection: "direct",
  },
  "kafka-broker-outage": {
    testFile: "tests/integration/failure-lab.kafka-broker-outage.test.ts",
    reportFile: "kafka-broker-outage.html",
    connection: "direct",
  },
} as const;

export type ScenarioId = keyof typeof scenarios;

export function isScenarioId(value: string): value is ScenarioId {
  return Object.prototype.hasOwnProperty.call(scenarios, value);
}

export interface ScenarioRun {
  id: string;
  scenarioId: ScenarioId;
  status: "RUNNING" | "PASSED" | "FAILED";
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  output: string;
  reportUrl?: string;
  error?: string;
}

const runs = new Map<string, ScenarioRun>();

let activeProcess: ChildProcess | null = null;
let activeRunId: string | null = null;

const MAX_OUTPUT_LENGTH = 100_000;

export function getScenarioRun(runId: string) {
  return runs.get(runId);
}

export function startScenarioRun(scenarioId: ScenarioId) {
  const scenario = scenarios[scenarioId];

  if (!scenario) {
    throw new Error("Unknown Failure Lab scenario.");
  }

  if (activeProcess) {
    throw new Error("Another Failure Lab experiment is already running.");
  }

 const vitestCli = resolve(
  process.cwd(),
  "node_modules/vitest/vitest.mjs",
);

  const runId = randomUUID();
  const startedAt = new Date();
  const startedTime = Date.now();

  const run: ScenarioRun = {
    id: runId,
    scenarioId,
    status: "RUNNING",
    startedAt: startedAt.toISOString(),
    output: "",
  };

  runs.set(runId, run);
  activeRunId = runId;

  const testEnv = {
    ...process.env,
    POSTGRES_DB: "ledgerlab_test",
    POSTGRES_HOST: "postgres",
    POSTGRES_PORT: "5432",
    APP_DB_HOST: scenario.connection === "proxy" ? "toxiproxy" : "postgres",
    APP_DB_PORT: scenario.connection === "proxy" ? "15433" : "5432",
    ADMIN_DB_PORT: "5432",
    FAILURE_LAB_ENABLED: "true",
    KAFKA_TOPIC: "ledger.transfer-events.failure-lab.v1",
    KAFKA_CONSUMER_GROUP_ID: "ledgerlab-failure-lab-v1",
    KAFKA_CONSUMER_NAME: "ledgerlab-failure-lab-v1",
    KAFKA_BROKERS: "kafka:29092",
    KAFKA_CONSUMER_ENABLED: "false",
    OUTBOX_PUBLISHER_ENABLED: "false",
  };

const child = spawn(
  process.execPath,
  [vitestCli, "run", scenario.testFile],
    {
      cwd: process.cwd(),
      env: testEnv,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  activeProcess = child;

  const appendOutput = (chunk: Buffer) => {
    run.output = (run.output + chunk.toString()).slice(
      -MAX_OUTPUT_LENGTH,
    );
  };

  child.stdout?.on("data", appendOutput);
  child.stderr?.on("data", appendOutput);

  child.on("error", (error) => {
    run.status = "FAILED";
    run.error = error.message;
    run.completedAt = new Date().toISOString();
    run.durationMs = Date.now() - startedTime;

    activeProcess = null;
    activeRunId = null;
  });

  child.on("close", (code) => {
    if (activeRunId !== runId) {
      return;
    }

    run.status = code === 0 ? "PASSED" : "FAILED";
    run.completedAt = new Date().toISOString();
    run.durationMs = Date.now() - startedTime;

    if (code !== 0) {
      run.error = `Integration test exited with code ${code}.`;
    }

    const reportPath = resolve(
      process.cwd(),
      "reports/failure-lab",
      scenario.reportFile,
    );

    if (existsSync(reportPath)) {
      run.reportUrl = `/api/failure-lab/runs/${runId}/report`;
    }

    activeProcess = null;
    activeRunId = null;
  });

  return run;
}
