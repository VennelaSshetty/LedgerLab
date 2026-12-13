
import { startOutboxPublisherRunner } from "./services/outbox-publisher.runner";

const publisher = startOutboxPublisherRunner();

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`${signal} received. Stopping publisher...`);

  try {
    await publisher.stop();
    process.exit(0);
  } catch (error) {
    console.error("Publisher shutdown failed:", error);
    process.exit(1);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.log("LedgerLab publisher process started");
