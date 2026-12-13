import { RecoveryMetrics } from "../../src/failure-lab/recovery-metrics";

import { describe, expect, it } from "vitest";

import { adminPool } from "../helpers/admin-pool";
import {
  cleanupStressFixture,
  createStressFixture,
  startStressServer,
} from "../helpers/transfer-stress-fixtures";
import { executeStressTransfers } from "../helpers/transfer-stress-harness";
import type { WorkloadTransfer } from "../../src/workload/types";
import { publishOutboxBatch } from "../../src/services/outbox-publisher.service";
import { KafkaOutboxTransport } from "../../src/services/kafka-outbox.transport";
import { verifyFailureLabInvariants } from "../helpers/failure-lab-verifier";
import { writeFailureLabReport } from "../../src/failure-lab/html-report";
import { writeIncidentReport } from "../../src/incident-analysis/incident.report-writer";

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { KafkaJS } from "@confluentinc/kafka-javascript";

const CONTAINER = "ledgerlab-kafka";

// Dedicated topic for this test. Never use the Failure Lab runtime topic.
const TOPIC = "ledger.transfer-events.kafka-outage-test.v1";


const DOCKER_SOCKET = "/var/run/docker.sock";

function docker(args: string[]): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
  }).trim();
}

function dockerEngine(
  method: string,
  path: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: DOCKER_SOCKET,
        path: `/v1.44${path}`,
        method,
      },
      (res) => {
        let body = "";

        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          const status = res.statusCode ?? 500;

          if (status >= 200 && status < 300 || status === 304) {
            resolve(body);
          } else {
            reject(new Error(`Docker Engine ${method} ${path}: ${status} ${body}`));
          }
        });
      },
    );

    req.on("error", reject);
    req.end();
  });
}

async function getKafkaStatus(): Promise<string> {
  if (existsSync(DOCKER_SOCKET)) {
    const body = await dockerEngine(
      "GET",
      `/containers/${CONTAINER}/json`,
    );
    return JSON.parse(body).State.Status;
  }

  return docker([
    "inspect",
    CONTAINER,
    "--format",
    "{{.State.Status}}",
  ]);
}

async function stopKafka(): Promise<void> {
  if (existsSync(DOCKER_SOCKET)) {
    await dockerEngine("POST", `/containers/${CONTAINER}/stop?t=10`);
  } else {
    docker(["stop", CONTAINER]);
  }
}

async function startKafka(): Promise<void> {
  if (existsSync(DOCKER_SOCKET)) {
    await dockerEngine("POST", `/containers/${CONTAINER}/start`);
  } else {
    docker(["start", CONTAINER]);
  }
}

function createKafkaAdmin() {
  const brokers = process.env.KAFKA_BROKERS ?? "127.0.0.1:9092";

  const kafka = new KafkaJS.Kafka({
    kafkaJS: {
      clientId: "failure-lab-kafka-outage-admin",
      brokers: [brokers],
    },
  });

  return kafka.admin();
}

async function waitForKafka(timeoutMs = 60_000): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const admin = createKafkaAdmin();

    try {
      await admin.connect();
      return;
    } catch {
      await delay(1_000);
    } finally {
      await admin.disconnect().catch(() => {});
    }
  }

  throw new Error("Kafka did not become ready within 60 seconds");
}

async function ensureTestTopicExists(): Promise<void> {
  const admin = createKafkaAdmin();

  try {
    await admin.connect();

    await admin.createTopics({
      topics: [
        {
          topic: TOPIC,
          numPartitions: 3,
          replicationFactor: 1,
        },
      ],
    });
  } finally {
    await admin.disconnect().catch(() => {});
  }
}


describe("Failure Lab: Kafka broker outage", () => {
  it(
    "commits transfers during a real Kafka outage and publishes their outbox events after recovery",
    async () => {
        const metrics = new RecoveryMetrics();
      const initialStatus = await getKafkaStatus();

      if (initialStatus !== "running") {
        throw new Error(
          `Kafka must already be running before this experiment. Current status: ${initialStatus}`,
        );
      }

      // Create the dedicated test topic if this is its first use.
      // Existing messages are preserved between test runs.
      await ensureTestTopicExists();

      const previousBrokers = process.env.KAFKA_BROKERS;
      const previousTopic = process.env.KAFKA_TOPIC;

      process.env.KAFKA_BROKERS ??= "127.0.0.1:9092";
      process.env.KAFKA_TOPIC = TOPIC;

      const fixture = await createStressFixture([
        "100000",
        "0",
      ]);

      let server: Awaited<ReturnType<typeof startStressServer>> | undefined;
      let transport: KafkaOutboxTransport | undefined;
      let brokerStopped = false;
      let recoveryStartedAt: number | undefined;

      try {
        server = await startStressServer();

        const [senderId, receiverId] = fixture.accountIds;

        const transfer: WorkloadTransfer = {
          requestId: "failure-lab-kafka-outage-request",
          correlationId: "failure-lab-kafka-outage-correlation",
          fromAccountId: senderId,
          toAccountId: receiverId,
          amountPaise: "10000",
          idempotencyKey: "failure-lab-kafka-outage-key",
          expectedValidity: "VALID",
        };

        console.log("Stopping the actual Kafka broker container...");

        await stopKafka();
        brokerStopped = true;

        console.log("Kafka broker is stopped.");

        // The financial transfer must not depend on Kafka availability.
        const results = await executeStressTransfers(
          [transfer],
          server.baseUrl,
          1,
          30_000,
        );

        expect(results).toHaveLength(1);
        expect(results[0].outcome).toBe("SUCCESS");

        console.log("Transfer committed successfully while Kafka was down.");

for (const result of results) {
  metrics.recordOperation(result.outcome === "SUCCESS");
}

console.log(
  "Transaction availability during Kafka outage:",
  metrics.getAvailabilityStatistics(),
);

        const transferResult = await adminPool.query<{
          id: string;
          status: string;
          amount_paise: string;
        }>(
          `SELECT id, status, amount_paise
           FROM transfers
           WHERE from_account_id = $1
             AND to_account_id = $2`,
          [senderId, receiverId],
        );

        expect(transferResult.rows).toHaveLength(1);
        expect(transferResult.rows[0].status).toBe("COMPLETED");
        expect(transferResult.rows[0].amount_paise).toBe("10000");

        const outboxBeforeRecovery = await adminPool.query<{
          id: string;
          status: string;
          attempts: number;
          published_at: Date | null;
        }>(
          `SELECT id, status, attempts, published_at
           FROM outbox
           WHERE transfer_id = $1`,
          [transferResult.rows[0].id],
        );

        expect(outboxBeforeRecovery.rows).toHaveLength(1);
        expect(outboxBeforeRecovery.rows[0].status).toBe("PENDING");
        expect(outboxBeforeRecovery.rows[0].attempts).toBe(0);
        expect(outboxBeforeRecovery.rows[0].published_at).toBeNull();

        console.log("Outbox event safely remains PENDING.");

        // Restore the actual Kafka broker.
        console.log("Restarting Kafka broker...");

        recoveryStartedAt = metrics.startRecoveryTimer();
        await startKafka();
        brokerStopped = false;

        await waitForKafka();

        console.log("Kafka broker is healthy again.");

        // KafkaOutboxTransport reads KAFKA_TOPIC in its constructor.
        // At this point it is configured to use the dedicated test topic.
        transport = new KafkaOutboxTransport();
        await transport.connect();

        const publishResult = await publishOutboxBatch(
          transport,
          10,
          30,
          [transferResult.rows[0].id],
        );

        expect(publishResult.published).toBe(1);
        expect(publishResult.failed).toBe(0);
        expect(publishResult.leaseLost).toBe(0);

        if (recoveryStartedAt === undefined) {
  throw new Error("Kafka recovery timer was not started");
}

const recovery = metrics.recordRecovery(
  recoveryStartedAt,
  "successful outbox publication",
);

console.log("Kafka recovery metrics:", recovery);
console.log(
  "Recovery statistics:",
  metrics.getRecoveryStatistics(),
);

        const outboxAfterRecovery = await adminPool.query<{
          status: string;
          attempts: number;
          published_at: Date | null;
          locked_until: Date | null;
        }>(
          `SELECT status, attempts, published_at, locked_until
           FROM outbox
           WHERE id = $1`,
          [outboxBeforeRecovery.rows[0].id],
        );

        expect(outboxAfterRecovery.rows).toHaveLength(1);
        expect(outboxAfterRecovery.rows[0].status).toBe("PUBLISHED");
        expect(outboxAfterRecovery.rows[0].attempts).toBe(1);
        expect(outboxAfterRecovery.rows[0].published_at).not.toBeNull();
        expect(outboxAfterRecovery.rows[0].locked_until).toBeNull();

        // Verify the financial balances independently of Kafka.
        const balances = await adminPool.query<{
          id: string;
          balance_paise: string;
        }>(
          `SELECT id, balance_paise::text
           FROM accounts
           WHERE id = ANY($1::uuid[])`,
          [fixture.accountIds],
        );

        const balanceById = new Map(
          balances.rows.map((row) => [
            row.id,
            row.balance_paise,
          ]),
        );

        expect(balanceById.get(senderId)).toBe("90000");
        expect(balanceById.get(receiverId)).toBe("10000");
        
        const invariantResults = await verifyFailureLabInvariants();

await writeFailureLabReport({
  scenario: "Kafka Broker Outage",
  baseline: "Kafka broker available and outbox publishing operational",
  fault: "Kafka broker stopped during transfer processing",
  recovery: "Kafka restarted and pending outbox event successfully published",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});

await writeIncidentReport({
  scenario: "kafka-broker-outage",
  baseline: "Kafka broker available and outbox publishing operational",
  fault: "Kafka broker stopped during transfer processing",
  recovery: "Kafka restarted and pending outbox event successfully published",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});
        console.log(
          "Scenario 3 passed: financial transfer survived Kafka outage and its outbox event was published after recovery.",
        );
      } finally {
        // Disconnect any producer before restoring the broker.
        await transport?.disconnect().catch(() => undefined);

        // Never leave the shared Kafka broker stopped after this test.
        if (brokerStopped) {
          console.log("Safety cleanup: restarting Kafka broker...");
          await startKafka();
          await waitForKafka();
        }

        await server?.close();
        await cleanupStressFixture(fixture);

        if (previousBrokers === undefined) {
          delete process.env.KAFKA_BROKERS;
        } else {
          process.env.KAFKA_BROKERS = previousBrokers;
        }

        if (previousTopic === undefined) {
          delete process.env.KAFKA_TOPIC;
        } else {
          process.env.KAFKA_TOPIC = previousTopic;
        }
      }
    },
    120_000,
  );
});