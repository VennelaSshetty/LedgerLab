import "./config/naive-mode";
import app from "./app";
import { FaultController } from "./failure-lab/fault.controller";
import { startOutboxPublisherRunner } from "./services/outbox-publisher.runner";
import { startAccountTransferConsumerRunner } from "./services/account-transfer.consumer.runner";
import { handleAccountStatementEvent } from "./services/account-statement.handler";

const PORT = Number(process.env.PORT ?? 3000);

async function startServer(): Promise<void> {
  // Remove leftover Failure Lab faults before accepting traffic.
  if (process.env.FAILURE_LAB_ENABLED === "true") {
    const faultController = new FaultController({ enabled: true });
    const recovered = await faultController.recoverOrphanedFaults();

    console.log(
      `Failure Lab startup recovery complete. Removed ${recovered.length} orphaned fault(s).`,
    );
  }

  const server = app.listen(PORT, () => {
    console.log(`LedgerLab server running on port ${PORT}`);
  });

  const publisher =
    process.env.OUTBOX_PUBLISHER_ENABLED === "true"
      ? startOutboxPublisherRunner()
      : undefined;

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
          await consumerStartPromise;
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
}

void startServer().catch((error) => {
  console.error("LedgerLab startup failed:", error);
  process.exit(1);
});