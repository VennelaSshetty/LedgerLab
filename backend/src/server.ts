
import "./config/naive-mode";
import app from "./app";
import { startOutboxPublisherRunner } from "./services/outbox-publisher.runner";

const PORT = Number(process.env.PORT ?? 3000);

const server = app.listen(PORT, () => {
  console.log(`LedgerLab server running on port ${PORT}`);
});

const publisher =
  process.env.OUTBOX_PUBLISHER_ENABLED === "true"
    ? startOutboxPublisherRunner()
    : undefined;

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`${signal} received. Shutting down...`);

  server.close(async () => {
    try {
      await publisher?.stop();
      console.log("LedgerLab server stopped");
      process.exit(0);
    } catch (error) {
      console.error("Shutdown failed:", error);
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
