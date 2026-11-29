
import { KafkaJS } from "@confluentinc/kafka-javascript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pool } from "../../src/db/pool";
import {
  cleanupStressFixture,
  createStressFixture,
  startStressServer,
} from "../helpers/transfer-stress-fixtures";
import { generateWorkload } from "../../src/workload/generator";
import { executeStressTransfers } from "../helpers/transfer-stress-harness";

const TOPIC = "ledger.transfer-events.consumer-recovery-test.v1";
const CONSUMER_NAME = "ledgerlab-consumer-recovery-v1";
const GROUP_ID = "ledgerlab-consumer-recovery-v1";

const BROKERS = (process.env.KAFKA_BROKERS ?? "127.0.0.1:9092")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

describe("real Kafka consumer downtime recovery", () => {
  let fixture: Awaited<ReturnType<typeof createStressFixture>> | undefined;
  let server: Awaited<ReturnType<typeof startStressServer>> | undefined;
  let consumer:
    | { start(): Promise<void>; stop(): Promise<void> }
    | undefined;
  let producer: ReturnType<
    InstanceType<typeof KafkaJS.Kafka>["producer"]
  > | undefined;

  let transferId = "";
  let eventIds: string[] = [];

  const previousEnv = {
    topic: process.env.KAFKA_TOPIC,
    group: process.env.KAFKA_CONSUMER_GROUP_ID,
    name: process.env.KAFKA_CONSUMER_NAME,
  };

  beforeAll(async () => {
    // The production consumer reads these values when its module loads.
    process.env.KAFKA_TOPIC = TOPIC;
    process.env.KAFKA_CONSUMER_GROUP_ID = GROUP_ID;
    process.env.KAFKA_CONSUMER_NAME = CONSUMER_NAME;

    fixture = await createStressFixture([
      "1000000",
      "1000000",
    ]);

    server = await startStressServer();

    const workload = generateWorkload(
      {
        seed: 72941,
        accountCount: 2,
        transferCount: 1,
        minAmountPaise: "500",
        maxAmountPaise: "500",
        invalidRequestPercentage: 0,
        concurrency: 1,
      },
      fixture.accountIds,
    );

    await executeStressTransfers(
      workload.transfers,
      server.baseUrl,
      1,
    );

    const transferResult = await pool.query<{
      id: string;
      from_account_id: string;
      to_account_id: string;
      amount_paise: string;
    }>(
      `SELECT id, from_account_id, to_account_id, amount_paise
       FROM transfers
       WHERE from_account_id = ANY($1::uuid[])
         AND to_account_id = ANY($1::uuid[])`,
      [fixture.accountIds],
    );

    expect(transferResult.rows).toHaveLength(1);

    const transfer = transferResult.rows[0];
    transferId = transfer.id;

    const occurredAt = new Date().toISOString();

    const events = [
      {
        schemaVersion: 1,
        eventId: `${transfer.id}:DEBIT`,
        eventType: "ACCOUNT_DEBITED",
        transferId: transfer.id,
        accountId: transfer.from_account_id,
        amountPaise: transfer.amount_paise,
        occurredAt,
      },
      {
        schemaVersion: 1,
        eventId: `${transfer.id}:CREDIT`,
        eventType: "ACCOUNT_CREDITED",
        transferId: transfer.id,
        accountId: transfer.to_account_id,
        amountPaise: transfer.amount_paise,
        occurredAt,
      },
    ];

    eventIds = events.map((event) => event.eventId);

    // Publish while the test consumer is NOT running.
    const kafka = new KafkaJS.Kafka({
      kafkaJS: {
        clientId: "ledgerlab-recovery-test-producer",
        brokers: BROKERS,
      },
    });

    producer = kafka.producer();

    await producer.connect();

    await producer.send({
      topic: TOPIC,
      messages: events.map((event) => ({
        key: event.accountId,
        value: JSON.stringify(event),
      })),
    });

    // Load the real production consumer only after setting its environment.
    const { createAccountTransferConsumer } = await import(
      "../../src/services/account-transfer.consumer"
    );
    const { handleAccountStatementEvent } = await import(
      "../../src/services/account-statement.handler"
    );

    consumer = createAccountTransferConsumer(
      handleAccountStatementEvent,
    );
  }, 60_000);

  afterAll(async () => {
    if (consumer) {
      await consumer.stop().catch(() => {});
    }

    if (producer) {
      await producer.disconnect().catch(() => {});
    }

    if (fixture) {
      await cleanupStressFixture(fixture);
    }

    if (server) {
      await server.close();
    }

    if (previousEnv.topic === undefined) {
      delete process.env.KAFKA_TOPIC;
    } else {
      process.env.KAFKA_TOPIC = previousEnv.topic;
    }

    if (previousEnv.group === undefined) {
      delete process.env.KAFKA_CONSUMER_GROUP_ID;
    } else {
      process.env.KAFKA_CONSUMER_GROUP_ID = previousEnv.group;
    }

    if (previousEnv.name === undefined) {
      delete process.env.KAFKA_CONSUMER_NAME;
    } else {
      process.env.KAFKA_CONSUMER_NAME = previousEnv.name;
    }
  });

  it(
    "processes events accumulated during consumer downtime after restart",
    async () => {
      expect(consumer).toBeDefined();

      // Prove the events have not yet been processed.
      const before = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM processed_events
         WHERE consumer_name = $1
           AND event_id = ANY($2::text[])`,
        [CONSUMER_NAME, eventIds],
      );

      expect(Number(before.rows[0].count)).toBe(0);

      // Start the real Kafka consumer after both events are already published.
      await consumer!.start();

      const deadline = Date.now() + 30_000;
      let processedCount = 0;
      let statementCount = 0;

      // Wait for actual database effects, not an arbitrary sleep.
      while (Date.now() < deadline) {
        const processed = await pool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM processed_events
           WHERE consumer_name = $1
             AND event_id = ANY($2::text[])`,
          [CONSUMER_NAME, eventIds],
        );

        const statements = await pool.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM account_statement_entries
           WHERE account_id = ANY($1::uuid[])
             AND transfer_id = $2`,
          [fixture!.accountIds, transferId],
        );

        processedCount = Number(processed.rows[0].count);
        statementCount = Number(statements.rows[0].count);

        if (processedCount === 2 && statementCount === 2) {
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      expect(processedCount).toBe(2);
      expect(statementCount).toBe(2);

      const projections = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM account_balance_projections
         WHERE account_id = ANY($1::uuid[])`,
        [fixture!.accountIds],
      );

      expect(Number(projections.rows[0].count)).toBe(2);

      const duplicates = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM (
           SELECT event_id
           FROM processed_events
           WHERE consumer_name = $1
             AND event_id = ANY($2::text[])
           GROUP BY event_id
           HAVING COUNT(*) > 1
         ) duplicate_events`,
        [CONSUMER_NAME, eventIds],
      );

      expect(Number(duplicates.rows[0].count)).toBe(0);
    },
    45_000,
  );
});
