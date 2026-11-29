import { KafkaJS } from "@confluentinc/kafka-javascript";
import { processAccountTransferEvent } from "../services/processed-event.service";
import { handleAccountStatementEvent } from "../services/account-statement.handler";
import { deserializeAccountTransferEvent } from "../services/account-transfer-event.validator";
import { pool } from "../db/pool";

const BROKERS = (process.env.KAFKA_BROKERS ?? "127.0.0.1:9092")
  .split(",")
  .map((broker) => broker.trim())
  .filter(Boolean);

const TOPIC = "ledger.transfer-events.failure-lab.v1";
const GROUP_ID = "ledgerlab-account-projections-replay-v1";
const CONSUMER_NAME = "account-projections-replay-v1";

const kafka = new KafkaJS.Kafka({
  kafkaJS: {
    clientId: "ledgerlab-projection-replay",
    brokers: BROKERS,
  },
});

const admin = kafka.admin();

const consumer = kafka.consumer({
  kafkaJS: {
    groupId: GROUP_ID,
    autoCommit: false,
  },
  "auto.offset.reset": "earliest",
});

type TargetPartition = {
  partition: number;
  endOffset: bigint;
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  let adminConnected = false;
  let consumerConnected = false;
  let fatalError: unknown;

  try {
    const dbResult = await pool.query("SELECT current_database() AS name");

if (dbResult.rows[0]?.name !== "ledgerlab_test") {
  throw new Error(
    `Replay refused: expected ledgerlab_test, connected to ${dbResult.rows[0]?.name}`,
  );
}

console.log("Database verified: ledgerlab_test");

    await admin.connect();
    adminConnected = true;

    // Capture a fixed end-offset snapshot before replay begins.
    const watermarks = await admin.fetchTopicOffsets(TOPIC);

    if (watermarks.length === 0) {
      throw new Error(`No partitions found for topic ${TOPIC}`);
    }

    const targets: TargetPartition[] = watermarks.map((item) => {
      if (BigInt(item.low) !== 0n) {
        throw new Error(
          `Cannot guarantee full replay: partition ${item.partition} begins at offset ${item.low}, not 0`,
        );
      }

      return {
        partition: item.partition,
        endOffset: BigInt(item.high),
      };
    });

    console.log(`Replay topic: ${TOPIC}`);
    console.log(`Replay group: ${GROUP_ID}`);
    console.log(`Replay consumer: ${CONSUMER_NAME}`);

    for (const target of targets) {
      console.log(
        `Partition ${target.partition}: target end offset ${target.endOffset}`,
      );
    }

    await consumer.connect();
    consumerConnected = true;

    await consumer.subscribe({ topic: TOPIC });

    // Processing and PostgreSQL commit happen before the Kafka offset commit.
    await consumer.run({
      partitionsConsumedConcurrently: 1,
      eachMessage: async ({ topic, partition, message }) => {
        try {
          if (message.value === null) {
            throw new Error(
              `Kafka message has no value: ${topic}[${partition}]@${message.offset}`,
            );
          }

          const event = deserializeAccountTransferEvent(
            message.value.toString("utf8"),
          );

          await processAccountTransferEvent(
            CONSUMER_NAME,
            event,
            handleAccountStatementEvent,
          );

          const nextOffset = (BigInt(message.offset) + 1n).toString();

          await consumer.commitOffsets([
            {
              topic,
              partition,
              offset: nextOffset,
            },
          ]);

          console.log(
            `Processed ${event.eventId} | partition ${partition} | next offset ${nextOffset}`,
          );
        } catch (error) {
          fatalError = error;
          throw error;
        }
      },
    });

    // Completion is based on committed offsets, not elapsed time.
    const deadline = Date.now() + 120_000;

    while (true) {
      if (fatalError) {
        throw fatalError;
      }

      if (Date.now() >= deadline) {
        throw new Error(
          "Replay timed out before all partition offsets reached the captured end offsets",
        );
      }

      const groupOffsets = await admin.fetchOffsets({
        groupId: GROUP_ID,
        topics: [TOPIC],
      });

      const topicOffsets = groupOffsets.find(
        (item) => item.topic === TOPIC,
      );

      const committed = new Map(
        (topicOffsets?.partitions ?? []).map((item) => [
          item.partition,
          BigInt(item.offset),
        ]),
      );

      const caughtUp = targets.every((target) => {
        if (target.endOffset === 0n) {
          return true;
        }

        return (
          (committed.get(target.partition) ?? -1n) >= target.endOffset
        );
      });

      if (caughtUp) {
        break;
      }

      await delay(250);
    }

    console.log("REPLAY CAUGHT UP: all captured partition end offsets committed.");
  } finally {
    if (consumerConnected) {
      await consumer.stop().catch(() => undefined);
      await consumer.disconnect().catch(() => undefined);
    }

    if (adminConnected) {
      await admin.disconnect().catch(() => undefined);
    }
  }
}

main().catch((error: unknown) => {
  console.error("PROJECTION REPLAY FAILED:", error);
  process.exitCode = 1;
});
