import "./config/naive-mode";
import app from "./app";
import { startOutboxPublisherRunner } from "./services/outbox-publisher.runner";
import { startAccountTransferConsumerRunner } from "./services/account-transfer.consumer.runner";
import { handleAccountStatementEvent } from "./services/account-statement.handler";

const PORT = Number(process.env.PORT ?? 3000);

const server = app.listen(PORT, () => {
  console.log(`LedgerLab server running on port ${PORT}`);
});

// Start the outbox publisher independently.
const publisher =
  process.env.OUTBOX_PUBLISHER_ENABLED === "true"
    ? startOutboxPublisherRunner()
    : undefined;

// Start the consumer independently.
// The API server does not wait for Kafka to become available.
let consumer:
  | Awaited<ReturnType<typeof startAccountTransferConsumerRunner>>
  | undefined;

const consumerStartPromise = startAccountTransferConsumerRunner(
  handleAccountStatementEvent,
)
  .then((startedConsumer) => {
    consumer = startedConsumer;
  })
  .catch((error) => {
    console.error("Kafka consumer startup failed:", error);
  });

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`${signal} received. Shutting down...`);

  server.close(() => {
    void (async () => {
      try {
        // Wait for consumer startup to finish before stopping it.
        await consumerStartPromise;

        // Stop consuming before stopping the publisher.
        await consumer?.stop();

        await publisher?.stop();

        console.log("LedgerLab server stopped");
        process.exit(0);
      } catch (error) {
        console.error("Shutdown failed:", error);
        process.exit(1);
      }
    })();
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});