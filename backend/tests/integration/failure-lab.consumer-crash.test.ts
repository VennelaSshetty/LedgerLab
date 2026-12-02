
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { KafkaJS } from "@confluentinc/kafka-javascript";
import { afterAll, describe, expect, it } from "vitest";
import { executeStressTransfers } from "../helpers/transfer-stress-harness";

import { adminPool } from "../helpers/admin-pool";
import {
  cleanupStressFixture,
  createStressFixture,
  startStressServer,
} from "../helpers/transfer-stress-fixtures";
import { verifyFailureLabInvariants } from "../helpers/failure-lab-verifier";
import { RecoveryMetrics } from "../../src/failure-lab/recovery-metrics";
import { writeFailureLabReport } from "../../src/failure-lab/html-report";
import { writeIncidentReport } from "../../src/incident-analysis/incident.report-writer";

const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
const TOPIC = `ledger.failure-lab.consumer-crash-${suffix}`;
const GROUP_ID = `failure-lab-consumer-crash-${suffix}`;
const CONSUMER_NAME = `failure-lab-consumer-crash-${suffix}`;

const BROKERS = "127.0.0.1:9092";

function docker(args: string[]): void {
  execFileSync("docker", args, {
    stdio: "ignore",
    timeout: 30_000,
  });
}

function startWorker(
  pauseAfterCommit: boolean,
): ChildProcess {
  return spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "src/failure-lab/consumer-crash.worker.ts",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        KAFKA_BROKERS: BROKERS,
        KAFKA_TOPIC: TOPIC,
        KAFKA_CONSUMER_GROUP_ID: GROUP_ID,
        KAFKA_CONSUMER_NAME: CONSUMER_NAME,
        KAFKA_CONSUMER_ENABLED: "true",
        KAFKA_SESSION_TIMEOUT_MS: "6000",
KAFKA_HEARTBEAT_INTERVAL_MS: "2000",
        FAILURE_LAB_PAUSE_AFTER_DB_COMMIT: String(pauseAfterCommit),
        FAILURE_LAB_REPORT_OFFSET_COMMIT: "true",
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
}

function waitForMessage(
  child: ChildProcess,
  expectedType: string,
  timeoutMs = 30_000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(`Timed out waiting for child message: ${expectedType}`),
      );
    }, timeoutMs);

    const onMessage = (message: unknown) => {
      const data = message as Record<string, unknown>;

      if (data.type === "WORKER_ERROR") {
        cleanup();
        reject(new Error(String(data.error)));
        return;
      }

      if (data.type === expectedType) {
        cleanup();
        resolve(data);
      }
    };

    const onExit = (code: number | null, signal: string | null) => {
      cleanup();
      reject(
        new Error(
          `Consumer exited before ${expectedType}. Code=${code}, signal=${signal}`,
        ),
      );
    };

    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };

    child.on("message", onMessage);
    child.once("exit", onExit);
  });
}

async function terminateWorker(
  child: ChildProcess | undefined,
): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    child.once("exit", () => resolve());

    if (!child.kill()) {
      reject(new Error("Unable to terminate consumer child process"));
    }
  });
}

describe("Failure Lab: consumer process crash", () => {
  let fixture:
    | Awaited<ReturnType<typeof createStressFixture>>
    | undefined;

  let server:
    | Awaited<ReturnType<typeof startStressServer>>
    | undefined;

  let producer:
    | ReturnType<InstanceType<typeof KafkaJS.Kafka>["producer"]>
    | undefined;

  let firstWorker: ChildProcess | undefined;
  let recoveryWorker: ChildProcess | undefined;

  let topicCreated = false;

  afterAll(async () => {
    await terminateWorker(firstWorker).catch(() => {});
    await terminateWorker(recoveryWorker).catch(() => {});

    await producer?.disconnect().catch(() => {});

    if (topicCreated) {
      try {
        docker([
          "exec",
          "ledgerlab-kafka",
          "/opt/kafka/bin/kafka-topics.sh",
          "--bootstrap-server",
          "localhost:9092",
          "--delete",
          "--topic",
          TOPIC,
        ]);
      } catch {
        // The topic may already have been deleted.
      }
    }

    if (fixture) {
      await cleanupStressFixture(fixture);
    }

    await server?.close();
  });

  it(
    "redelivers after a real consumer crash without applying the projection twice",
    async () => {
      fixture = await createStressFixture([
        "100000",
        "0",
      ]);

      server = await startStressServer();

      const metrics = new RecoveryMetrics();

const [senderId, receiverId] = fixture.accountIds;

const transferRequest = {
  requestId: `consumer-crash-${suffix}`,
  correlationId: `consumer-crash-${suffix}`,
  fromAccountId: senderId,
  toAccountId: receiverId,
  amountPaise: "10000",
  idempotencyKey: `consumer-crash-${suffix}`,
  expectedValidity: "VALID" as const,
};

const executionResults = await executeStressTransfers(
  [transferRequest],
  server.baseUrl,
  1,
  30_000,
);

expect(executionResults).toHaveLength(1);
expect(executionResults[0].outcome).toBe("SUCCESS");

      const transferResult = await adminPool.query<{
        id: string;
        from_account_id: string;
        amount_paise: string;
      }>(
       `SELECT id, from_account_id, amount_paise
 FROM transfers
 WHERE from_account_id = $1
   AND to_account_id = $2
   AND amount_paise = $3
 ORDER BY created_at DESC
 LIMIT 1`,
[
  transferRequest.fromAccountId,
  transferRequest.toAccountId,
  transferRequest.amountPaise,
],
      );

      expect(transferResult.rows).toHaveLength(1);

      const transfer = transferResult.rows[0];
      const eventId = `${transfer.id}:DEBIT`;

      const kafka = new KafkaJS.Kafka({
        kafkaJS: {
          clientId: `failure-lab-crash-producer-${suffix}`,
          brokers: [BROKERS],
        },
      });

      producer = kafka.producer();
      await producer.connect();

      docker([
        "exec",
        "ledgerlab-kafka",
        "/opt/kafka/bin/kafka-topics.sh",
        "--bootstrap-server",
        "localhost:9092",
        "--create",
        "--topic",
        TOPIC,
        "--partitions",
        "3",
        "--replication-factor",
        "1",
      ]);

      topicCreated = true;

      await producer.send({
        topic: TOPIC,
        messages: [
          {
            key: senderId,
            value: JSON.stringify({
              schemaVersion: 1,
              eventId,
              eventType: "ACCOUNT_DEBITED",
              transferId: transfer.id,
              accountId: senderId,
              amountPaise: transfer.amount_paise,
              occurredAt: new Date().toISOString(),
            }),
          },
        ],
      });

      console.log("Published test event to dedicated Kafka topic.");

      // Start the consumer with the crash hook enabled.
      firstWorker = startWorker(true);

      await waitForMessage(firstWorker, "CONSUMER_READY");

      console.log("Consumer process started.");

      const crashMessage = await waitForMessage(
        firstWorker,
        "DB_COMMITTED_BEFORE_OFFSET",
      );

      expect(crashMessage.eventId).toBe(eventId);

      console.log(
        "PostgreSQL committed. Kafka offset has NOT been committed.",
      );

      const beforeCrash = await adminPool.query<{
        processed_count: string;
        statement_count: string;
      }>(
        `SELECT
           (
             SELECT COUNT(*)::text
             FROM processed_events
             WHERE consumer_name = $1 AND event_id = $2
           ) AS processed_count,
           (
             SELECT COUNT(*)::text
             FROM account_statement_entries
             WHERE event_id = $2
           ) AS statement_count`,
        [CONSUMER_NAME, eventId],
      );

      expect(beforeCrash.rows[0].processed_count).toBe("1");
      expect(beforeCrash.rows[0].statement_count).toBe("1");

      // Kill the real process before it can commit the Kafka offset.
      console.log("Killing consumer process before offset commit...");

      await terminateWorker(firstWorker);

      console.log("First consumer process terminated.");

      const recoveryStartedAt = metrics.startRecoveryTimer();

      // Restart with the SAME topic, group, and consumer name.
      // The offset is still uncommitted, so Kafka must redeliver.
   recoveryWorker = startWorker(false);

// Register both listeners immediately so neither IPC message is missed.
const [readyMessage, recoveredMessage] = await Promise.all([
  waitForMessage(recoveryWorker, "CONSUMER_READY"),
  waitForMessage(recoveryWorker, "OFFSET_COMMITTED"),
]);

      expect(recoveredMessage.eventId).toBe(eventId);

      console.log("Redelivered event safely acknowledged.");

      const recovery = metrics.recordRecovery(
  recoveryStartedAt,
  "Redelivered event acknowledged and Kafka offset committed",
);

console.log("Recovery:", recovery);

      const finalResult = await adminPool.query<{
        processed_count: string;
        statement_count: string;
        projection_balance: string;
      }>(
        `SELECT
           (
             SELECT COUNT(*)::text
             FROM processed_events
             WHERE consumer_name = $1 AND event_id = $2
           ) AS processed_count,
           (
             SELECT COUNT(*)::text
             FROM account_statement_entries
             WHERE event_id = $2
           ) AS statement_count,
           (
             SELECT balance_paise::text
             FROM account_balance_projections
             WHERE account_id = $3
           ) AS projection_balance`,
        [CONSUMER_NAME, eventId, senderId],
      );

      expect(finalResult.rows[0].processed_count).toBe("1");
      expect(finalResult.rows[0].statement_count).toBe("1");
      expect(finalResult.rows[0].projection_balance).toBe("90000");

      const invariantResults = await verifyFailureLabInvariants();

await writeFailureLabReport({
  scenario: "Consumer Crash",
  baseline: "Kafka consumer processing events normally",
  fault: "Consumer process terminated after database commit but before offset commit",
  recovery: "Replacement consumer processed the redelivered event and committed its offset",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  invariants: invariantResults,
});

await writeIncidentReport({
  scenario: "consumer-crash",
  baseline: "Kafka consumer processing events normally",
  fault: "Consumer process terminated after database commit but before offset commit",
  recovery: "Replacement consumer processed the redelivered event and committed its offset",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  
  invariants: invariantResults,
});

      console.log(
        "Scenario 4 passed: real consumer crash, Kafka redelivery, and exactly one committed projection effect.",
      );
    },
    120_000,
  );
});
