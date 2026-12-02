import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, describe, expect, it } from "vitest";

import { adminPool } from "../helpers/admin-pool";
import {
  cleanupStressFixture,
  createStressFixture,
  startStressServer,
} from "../helpers/transfer-stress-fixtures";
import { executeStressTransfers } from "../helpers/transfer-stress-harness";
import { verifyFailureLabInvariants } from "../helpers/failure-lab-verifier";
import { RecoveryMetrics } from "../../src/failure-lab/recovery-metrics";
import { writeFailureLabReport } from "../../src/failure-lab/html-report";
import { writeIncidentReport } from "../../src/incident-analysis/incident.report-writer";

const suffix = randomUUID().replace(/-/g, "").slice(0, 16);

const TOPIC = `ledger.failure-lab.publisher-crash-${suffix}`;
const GROUP_ID = `failure-lab-publisher-crash-${suffix}`;
const CONSUMER_NAME = `failure-lab-publisher-crash-${suffix}`;

const BROKERS = "127.0.0.1:9092";

function docker(args: string[]): void {
  execFileSync("docker", args, {
    stdio: "ignore",
    timeout: 30_000,
  });
}

function startConsumerWorker(): ChildProcess {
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
        FAILURE_LAB_PAUSE_AFTER_DB_COMMIT: "false",
        FAILURE_LAB_REPORT_OFFSET_COMMIT: "true",
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
}

function startPublisherWorker(
  transferId: string,
  pauseAfterPublish: boolean,
): ChildProcess {
  return spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "src/failure-lab/publisher-crash.worker.ts",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        KAFKA_BROKERS: BROKERS,
        KAFKA_TOPIC: TOPIC,
        FAILURE_LAB_TRANSFER_ID: transferId,
        FAILURE_LAB_PAUSE_AFTER_KAFKA_PUBLISH: String(
          pauseAfterPublish,
        ),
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
          `Child exited before ${expectedType}. Code=${code}, signal=${signal}`,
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

function waitForMessages(
  child: ChildProcess,
  expectedType: string,
  expectedCount: number,
  timeoutMs = 60_000,
): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const messages: Record<string, unknown>[] = [];

    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          `Timed out waiting for ${expectedCount} ${expectedType} messages. Received ${messages.length}.`,
        ),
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
        messages.push(data);

        if (messages.length === expectedCount) {
          cleanup();
          resolve(messages);
        }
      }
    };

    const onExit = (code: number | null, signal: string | null) => {
      cleanup();
      reject(
        new Error(
          `Consumer exited before receiving all messages. Code=${code}, signal=${signal}. Received ${messages.length}/${expectedCount}.`,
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
      reject(new Error("Unable to terminate child process"));
    }
  });
}

describe("Failure Lab: publisher crash after Kafka publication", () => {
  let fixture:
    | Awaited<ReturnType<typeof createStressFixture>>
    | undefined;

  let server:
    | Awaited<ReturnType<typeof startStressServer>>
    | undefined;

  let consumer: ChildProcess | undefined;
  let firstPublisher: ChildProcess | undefined;
  let recoveryPublisher: ChildProcess | undefined;

  let topicCreated = false;
  let transferId: string | undefined;
  let eventIds: string[] = [];

  afterAll(async () => {
    await terminateWorker(firstPublisher).catch(() => {});
    await terminateWorker(recoveryPublisher).catch(() => {});
    await terminateWorker(consumer).catch(() => {});

    if (eventIds.length > 0) {
      await adminPool.query(
        `DELETE FROM processed_events
         WHERE event_id = ANY($1::text[])`,
        [eventIds],
      ).catch(() => {});
    }

    if (fixture) {
      await cleanupStressFixture(fixture).catch(() => {});
    }

    await server?.close().catch(() => {});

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
  });

  it(
    "retries publication after a real publisher crash without duplicating financial effects",
    async () => {
      fixture = await createStressFixture(["100000", "0"]);
      server = await startStressServer();

      const metrics = new RecoveryMetrics();

      // Create an isolated topic for this experiment.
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

      const [senderId, receiverId] = fixture.accountIds;

      const transferRequest = {
        requestId: `publisher-crash-${suffix}`,
        correlationId: `publisher-crash-${suffix}`,
        fromAccountId: senderId,
        toAccountId: receiverId,
        amountPaise: "10000",
        idempotencyKey: `publisher-crash-${suffix}`,
        expectedValidity: "VALID" as const,
      };

      const transferResults = await executeStressTransfers(
        [transferRequest],
        server.baseUrl,
        1,
        30_000,
      );

      expect(transferResults).toHaveLength(1);
      expect(transferResults[0].outcome).toBe("SUCCESS");

      const transferResult = await adminPool.query<{
        id: string;
      }>(
        `SELECT id
         FROM transfers
         WHERE from_account_id = $1
           AND to_account_id = $2
           AND amount_paise = $3
         ORDER BY created_at DESC
         LIMIT 1`,
        [senderId, receiverId, "10000"],
      );

      expect(transferResult.rows).toHaveLength(1);
      transferId = transferResult.rows[0].id;

      const outboxResult = await adminPool.query<{
        id: string;
        status: string;
        attempts: number;
      }>(
        `SELECT id, status, attempts
         FROM outbox
         WHERE transfer_id = $1`,
        [transferId],
      );

      expect(outboxResult.rows).toHaveLength(1);
      expect(outboxResult.rows[0].status).toBe("PENDING");
      expect(outboxResult.rows[0].attempts).toBe(0);

      const outboxId = outboxResult.rows[0].id;

      eventIds = [
        `${outboxId}:DEBIT`,
        `${outboxId}:CREDIT`,
      ];

      // Start the real consumer before publishing.
      consumer = startConsumerWorker();
      await waitForMessage(consumer, "CONSUMER_READY");

      // Register the four-message listener before publishing anything.
      // Two original records + two records from the retry.
      const fourDeliveries = waitForMessages(
        consumer,
        "OFFSET_COMMITTED",
        4,
      );

      console.log("Consumer is ready. Starting first publisher process.");

      // First publisher sends both Kafka records and pauses before DB ACK.
      firstPublisher = startPublisherWorker(transferId, true);

      await waitForMessage(firstPublisher, "PUBLISHER_READY");

      const publishedBeforeCrash = await waitForMessage(
        firstPublisher,
        "KAFKA_PUBLISHED_BEFORE_DB_ACK",
      );

      expect(publishedBeforeCrash.eventId).toBe(outboxId);

      const stateBeforeCrash = await adminPool.query<{
        status: string;
        attempts: number;
        locked_until: Date | null;
        published_at: Date | null;
      }>(
        `SELECT status, attempts, locked_until, published_at
         FROM outbox
         WHERE id = $1`,
        [outboxId],
      );

      expect(stateBeforeCrash.rows).toHaveLength(1);
      expect(stateBeforeCrash.rows[0].status).toBe("PROCESSING");
      expect(stateBeforeCrash.rows[0].attempts).toBe(1);
      expect(stateBeforeCrash.rows[0].locked_until).not.toBeNull();
      expect(stateBeforeCrash.rows[0].published_at).toBeNull();

      console.log(
        "Kafka confirmed publication. PostgreSQL acknowledgement has not happened.",
      );

      // Kill the actual publisher process in the vulnerable window.
      await terminateWorker(firstPublisher);

      console.log("First publisher process terminated.");

      const recoveryStartedAt = metrics.startRecoveryTimer();

      // The worker polls until the 2-second lease expires.
      // It then republishes the same outbox event and acknowledges it.
      recoveryPublisher = startPublisherWorker(transferId, false);

      await waitForMessage(recoveryPublisher, "PUBLISHER_READY");

      const acknowledgement = await waitForMessage(
        recoveryPublisher,
        "OUTBOX_ACKNOWLEDGED",
        45_000,
      );

      expect(acknowledgement.type).toBe("OUTBOX_ACKNOWLEDGED");

      const recovery = metrics.recordRecovery(
  recoveryStartedAt,
  "Outbox publication acknowledged in PostgreSQL",
);

console.log("Recovery:", recovery);

      const deliveries = await fourDeliveries;

      expect(deliveries).toHaveLength(4);

      const deliveredEventIds = deliveries.map(
        (message) => message.eventId,
      );

      expect(
        deliveredEventIds.filter((id) => id === eventIds[0]),
      ).toHaveLength(2);

      expect(
        deliveredEventIds.filter((id) => id === eventIds[1]),
      ).toHaveLength(2);

      console.log(
        "Kafka delivered both original records and both duplicate retry records.",
      );

      // Verify the outbox lifecycle and retry count.
      const finalOutbox = await adminPool.query<{
        status: string;
        attempts: number;
        published_at: Date | null;
        locked_until: Date | null;
      }>(
        `SELECT status, attempts, published_at, locked_until
         FROM outbox
         WHERE id = $1`,
        [outboxId],
      );

      expect(finalOutbox.rows).toHaveLength(1);
      expect(finalOutbox.rows[0].status).toBe("PUBLISHED");
      expect(finalOutbox.rows[0].attempts).toBe(2);
      expect(finalOutbox.rows[0].published_at).not.toBeNull();
      expect(finalOutbox.rows[0].locked_until).toBeNull();

      // Verify duplicate delivery caused only one effect per event.
      const processingResult = await adminPool.query<{
        processed_count: string;
        statement_count: string;
      }>(
        `SELECT
           (
             SELECT COUNT(*)::text
             FROM processed_events
             WHERE consumer_name = $1
               AND event_id = ANY($2::text[])
           ) AS processed_count,
           (
             SELECT COUNT(*)::text
             FROM account_statement_entries
             WHERE event_id = ANY($2::text[])
           ) AS statement_count`,
        [CONSUMER_NAME, eventIds],
      );

      expect(processingResult.rows[0].processed_count).toBe("2");
      expect(processingResult.rows[0].statement_count).toBe("2");

      // Verify the final account projections.
      const balances = await adminPool.query<{
        account_id: string;
        balance_paise: string;
      }>(
        `SELECT account_id, balance_paise::text
         FROM account_balance_projections
         WHERE account_id = ANY($1::uuid[])`,
        [fixture.accountIds],
      );

      const balanceByAccount = new Map(
        balances.rows.map((row) => [
          row.account_id,
          row.balance_paise,
        ]),
      );

      expect(balanceByAccount.get(senderId)).toBe("90000");
      expect(balanceByAccount.get(receiverId)).toBe("10000");
      const invariantResults = await verifyFailureLabInvariants();

await writeFailureLabReport({
  scenario: "Publisher Crash",
  baseline: "Outbox publisher processing pending events normally",
  fault: "Publisher terminated after Kafka publication but before PostgreSQL acknowledgement",
  recovery: "Publisher recovered and acknowledged the outbox event",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  invariants: invariantResults,
});

await writeIncidentReport({
  scenario: "publisher-crash",
  baseline: "Outbox publisher processing pending events normally",
  fault: "Publisher terminated after Kafka publication but before PostgreSQL acknowledgement",
  recovery: "Publisher recovered and acknowledged the outbox event",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  
  invariants: invariantResults,
});
      console.log(
        "Scenario 5 passed: publisher crashed after Kafka publication, lease recovery republished the event, and duplicate delivery produced no duplicate financial effects.",
      );
    },
    120_000,
  );
});