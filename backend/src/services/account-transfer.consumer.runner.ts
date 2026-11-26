import type { AccountTransferEventHandler } from "./processed-event.service";
import { createAccountTransferConsumer } from "./account-transfer.consumer";

export async function startAccountTransferConsumerRunner(
  handler: AccountTransferEventHandler,
) {
  if (process.env.KAFKA_CONSUMER_ENABLED !== "true") {
    console.log("Kafka consumer disabled");
    return undefined;
  }

  const consumer = createAccountTransferConsumer(handler);

  await consumer.start();

  console.log("Kafka account-transfer consumer started");

  return {
    async stop(): Promise<void> {
      await consumer.stop();
      console.log("Kafka account-transfer consumer stopped");
    },
  };
}