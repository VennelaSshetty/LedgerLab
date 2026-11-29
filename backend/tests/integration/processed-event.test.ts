import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { randomUUID } from "node:crypto";

import { adminPool } from "../helpers/admin-pool";
import { processAccountTransferEvent } from "../../src/services/processed-event.service";
import type { AccountTransferEvent } from "../../src/services/kafka-outbox.transport";
import { createAccountTransferConsumer } from "../../src/services/account-transfer.consumer";

const suffix = randomUUID().replace(/-/g, "");
const CONSUMER = `group-d-test-${suffix}`;
const EFFECTS_TABLE = `processed_event_effects_${suffix}`;

function createEvent(): AccountTransferEvent {
  const outboxId = randomUUID();

  return {
    schemaVersion: 1,
    eventId: `${outboxId}:DEBIT`,
    eventType: "ACCOUNT_DEBITED",
    transferId: randomUUID(),
    accountId: randomUUID(),
    amountPaise: "1000",
    occurredAt: new Date().toISOString(),
  };
}

async function countEffects(eventId: string): Promise<number> {
  const result = await adminPool.query(
    `SELECT COUNT(*)::int AS count
     FROM "${EFFECTS_TABLE}"
     WHERE event_id = $1`,
    [eventId],
  );

  return result.rows[0].count;
}

function createKafkaDouble(failFirstCommit = false) {
  let eachMessage:
    | ((payload: {
        topic: string;
        partition: number;
        message: {
          value: Buffer | null;
          offset: string;
        };
      }) => Promise<void>)
    | undefined;

  let commitAttempts = 0;

  const client = {
    connect: async () => {},
    subscribe: async () => {},
    run: async (config: {
      eachMessage: typeof eachMessage;
    }) => {
      eachMessage = config.eachMessage;
    },
    commitOffsets: async () => {
      commitAttempts++;

      if (failFirstCommit && commitAttempts === 1) {
        throw new Error("Simulated Kafka offset commit failure");
      }
    },
    stop: async () => {},
    disconnect: async () => {},
  };

  return {
    client,
    get commitAttempts() {
      return commitAttempts;
    },
    async deliver(event: AccountTransferEvent) {
      if (!eachMessage) {
        throw new Error("Consumer has not started");
      }

      await eachMessage({
        topic: "ledger.transfer-events.v1",
        partition: 0,
        message: {
          value: Buffer.from(JSON.stringify(event)),
          offset: "0",
        },
      });
    },
  };
}

describe("Atomic idempotent event processing", () => {
  beforeAll(async () => {
    await adminPool.query(`
      CREATE TABLE "${EFFECTS_TABLE}" (
        event_id TEXT PRIMARY KEY,
        effect_count INTEGER NOT NULL DEFAULT 1
      )
    `);

    await adminPool.query(`
      GRANT SELECT, INSERT
      ON TABLE "${EFFECTS_TABLE}"
      TO ledgerlab_app
    `);
  });

  it("processes a new event and commits its database effect", async () => {
    const event = createEvent();
    let handlerCalls = 0;

    const result = await processAccountTransferEvent(
      CONSUMER,
      event,
      async (client, receivedEvent) => {
        handlerCalls++;

        await client.query(
          `INSERT INTO "${EFFECTS_TABLE}" (event_id)
           VALUES ($1)`,
          [receivedEvent.eventId],
        );
      },
    );

    expect(result).toBe("processed");
    expect(handlerCalls).toBe(1);
    expect(await countEffects(event.eventId)).toBe(1);
  });

  it("skips the handler when the same event is delivered again", async () => {
    const event = createEvent();
    let handlerCalls = 0;

    const handler = async (client: import("pg").PoolClient) => {
      handlerCalls++;

      await client.query(
        `INSERT INTO "${EFFECTS_TABLE}" (event_id)
         VALUES ($1)`,
        [event.eventId],
      );
    };

    const first = await processAccountTransferEvent(
      CONSUMER,
      event,
      handler,
    );

    const second = await processAccountTransferEvent(
      CONSUMER,
      event,
      handler,
    );

    expect(first).toBe("processed");
    expect(second).toBe("duplicate");
    expect(handlerCalls).toBe(1);
    expect(await countEffects(event.eventId)).toBe(1);
  });

  it("rolls back the processed-event record and effect when the handler fails", async () => {
    const event = createEvent();

    await expect(
      processAccountTransferEvent(
        CONSUMER,
        event,
        async (client, receivedEvent) => {
          await client.query(
            `INSERT INTO "${EFFECTS_TABLE}" (event_id)
             VALUES ($1)`,
            [receivedEvent.eventId],
          );

          throw new Error("Simulated handler failure");
        },
      ),
    ).rejects.toThrow("Simulated handler failure");

    const processed = await adminPool.query(
      `SELECT 1
       FROM processed_events
       WHERE consumer_name = $1 AND event_id = $2`,
      [CONSUMER, event.eventId],
    );

    expect(processed.rows).toHaveLength(0);
    expect(await countEffects(event.eventId)).toBe(0);
  });

  it("successfully retries an event after its previous processing rolled back", async () => {
    const event = createEvent();

    await expect(
      processAccountTransferEvent(
        CONSUMER,
        event,
        async () => {
          throw new Error("First attempt failed");
        },
      ),
    ).rejects.toThrow("First attempt failed");

    const retry = await processAccountTransferEvent(
      CONSUMER,
      event,
      async (client, receivedEvent) => {
        await client.query(
          `INSERT INTO "${EFFECTS_TABLE}" (event_id)
           VALUES ($1)`,
          [receivedEvent.eventId],
        );
      },
    );

    expect(retry).toBe("processed");
    expect(await countEffects(event.eventId)).toBe(1);
  });

  it("allows only one committed effect for concurrent duplicate deliveries", async () => {
    const event = createEvent();
    let handlerCalls = 0;

    const handler = async (
      client: import("pg").PoolClient,
      receivedEvent: AccountTransferEvent,
    ) => {
      handlerCalls++;

      await client.query(
        `INSERT INTO "${EFFECTS_TABLE}" (event_id)
         VALUES ($1)`,
        [receivedEvent.eventId],
      );

      // Keep the first transaction open briefly so the
      // competing insert encounters the uncommitted unique key.
      await new Promise((resolve) => setTimeout(resolve, 100));
    };

    const results = await Promise.all([
      processAccountTransferEvent(CONSUMER, event, handler),
      processAccountTransferEvent(CONSUMER, event, handler),
    ]);

    expect(results.filter((result) => result === "processed")).toHaveLength(1);
    expect(results.filter((result) => result === "duplicate")).toHaveLength(1);
    expect(handlerCalls).toBe(1);
    expect(await countEffects(event.eventId)).toBe(1);
  });

    it("does not repeat the database effect when Kafka offset commit fails", async () => {
    const event = createEvent();
    const kafka = createKafkaDouble(true);

    const consumer = createAccountTransferConsumer(
      async (client, receivedEvent) => {
        await client.query(
          `INSERT INTO "${EFFECTS_TABLE}" (event_id)
           VALUES ($1)`,
          [receivedEvent.eventId],
        );
      },
      kafka.client as never,
      CONSUMER,
    );

    await consumer.start();

    // PostgreSQL commits, but Kafka offset commit fails.
    await expect(kafka.deliver(event)).rejects.toThrow(
      "Simulated Kafka offset commit failure",
    );

    expect(await countEffects(event.eventId)).toBe(1);

    // Kafka redelivers the same message.
    // PostgreSQL recognises it as a duplicate.
    await kafka.deliver(event);

    expect(await countEffects(event.eventId)).toBe(1);
    expect(kafka.commitAttempts).toBe(2);

    await consumer.stop();
  });

  it("skips an already committed event after consumer restart and redelivery", async () => {
    const event = createEvent();
    let handlerCalls = 0;

    const handler = async (
      client: import("pg").PoolClient,
      receivedEvent: AccountTransferEvent,
    ) => {
      handlerCalls++;

      await client.query(
        `INSERT INTO "${EFFECTS_TABLE}" (event_id)
         VALUES ($1)`,
        [receivedEvent.eventId],
      );
    };

    // First consumer processes and commits the event.
  const firstKafka = createKafkaDouble();

const firstConsumer = createAccountTransferConsumer(
  handler,
  firstKafka.client as never,
  CONSUMER,
);

    await firstConsumer.start();
    await firstKafka.deliver(event);
    await firstConsumer.stop();

    // A new consumer instance receives the same event again.
const restartedKafka = createKafkaDouble();

const restartedConsumer = createAccountTransferConsumer(
  handler,
  restartedKafka.client as never,
  CONSUMER,
);
    await restartedConsumer.start();
    await restartedKafka.deliver(event);

    expect(handlerCalls).toBe(1);
    expect(await countEffects(event.eventId)).toBe(1);
    expect(restartedKafka.commitAttempts).toBe(1);

    await restartedConsumer.stop();
  });

  afterAll(async () => {
    await adminPool.query(
      `DELETE FROM processed_events
       WHERE consumer_name = $1`,
      [CONSUMER],
    );

    await adminPool.query(
      `DROP TABLE IF EXISTS "${EFFECTS_TABLE}"`,
    );

    await adminPool.end();
  });
});