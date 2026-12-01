import { KafkaJS } from "@confluentinc/kafka-javascript";
import type { AccountTransferEventHandler } from "./processed-event.service";
import { processAccountTransferEvent } from "./processed-event.service";
import { deserializeAccountTransferEvent } from "./account-transfer-event.validator";

const BROKERS = (process.env.KAFKA_BROKERS ?? "127.0.0.1:9092")
  .split(",")
  .map((broker) => broker.trim())
  .filter(Boolean);

const TOPIC =
  process.env.KAFKA_TOPIC ?? "ledger.transfer-events.v1";

const GROUP_ID =
  process.env.KAFKA_CONSUMER_GROUP_ID ??
  "ledgerlab-account-projections-v1";

const CONSUMER_NAME =
  process.env.KAFKA_CONSUMER_NAME ??
  "account-projections-v1";

const kafka = new KafkaJS.Kafka({
  kafkaJS: {
    clientId: "ledgerlab-account-consumer",
    brokers: BROKERS,
  },
});

type KafkaConsumerClient = ReturnType<typeof kafka.consumer>;

export function createAccountTransferConsumer(
  handler: AccountTransferEventHandler,
  consumerClient: KafkaConsumerClient = kafka.consumer({
  kafkaJS: {
    groupId: GROUP_ID,
    autoCommit: false,
    sessionTimeout: Number(
      process.env.KAFKA_SESSION_TIMEOUT_MS ?? 30000,
    ),
    heartbeatInterval: Number(
      process.env.KAFKA_HEARTBEAT_INTERVAL_MS ?? 3000,
    ),
  },
  "auto.offset.reset": "earliest",
}),
  consumerName: string = CONSUMER_NAME,
) {
  const consumer = consumerClient;

  return {
    async start(): Promise<void> {
      await consumer.connect();
await consumer.subscribe({
  topic: TOPIC,
});

      await consumer.run({
        partitionsConsumedConcurrently: 1,
        eachMessage: async ({ topic, partition, message }) => {
          if (message.value === null) {
            throw new Error(
              `Kafka message has no value: ${topic}[${partition}]@${message.offset}`,
            );
          }

          const event = deserializeAccountTransferEvent(
            message.value.toString("utf8"),
          );

          // This resolves only after the PostgreSQL transaction commits.
          // A duplicate also resolves safely after confirming it was processed.
          await processAccountTransferEvent(
  consumerName,
  event,
  handler,
);

// FAILURE LAB ONLY:
// Pause after PostgreSQL commits but before Kafka commits its offset.
if (
  process.env.FAILURE_LAB_PAUSE_AFTER_DB_COMMIT === "true" &&
  process.send
) {
  process.send({
    type: "DB_COMMITTED_BEFORE_OFFSET",
    eventId: event.eventId,
  });

  // The parent test process will terminate this child process.
  await new Promise<void>(() => {});
}

// Kafka offsets represent the NEXT message to consume.
const nextOffset = (BigInt(message.offset) + 1n).toString();

          // Commit only after successful PostgreSQL processing.
          await consumer.commitOffsets([
            {
              topic,
              partition,
              offset: nextOffset,
            },
          ]);

          if (
  process.env.FAILURE_LAB_REPORT_OFFSET_COMMIT === "true" &&
  process.send
) {
  process.send({
    type: "OFFSET_COMMITTED",
    eventId: event.eventId,
  });
}
        },
      });
    },

    async stop(): Promise<void> {
      await consumer.stop();
      await consumer.disconnect();
    },
  };
}