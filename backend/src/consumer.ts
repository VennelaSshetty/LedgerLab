
import { startAccountTransferConsumerRunner } from "./services/account-transfer.consumer.runner";
import { handleAccountStatementEvent } from "./services/account-statement.handler";

async function startConsumer(): Promise<void> {
  const consumer = await startAccountTransferConsumerRunner(
    handleAccountStatementEvent,
  );

  if (!consumer) {
    throw new Error("Consumer is disabled. Check KAFKA_CONSUMER_ENABLED.");
  }
  
  const stopConsumer = consumer.stop.bind(consumer);

  let shuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`${signal} received. Stopping consumer...`);

    try {
      await stopConsumer();
      process.exit(0);
    } catch (error) {
      console.error("Consumer shutdown failed:", error);
      process.exit(1);
    }
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  console.log("LedgerLab consumer process started");
}

void startConsumer().catch((error) => {
  console.error("Consumer startup failed:", error);
  process.exit(1);
});
