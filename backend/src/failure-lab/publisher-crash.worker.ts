import { setTimeout as delay } from "node:timers/promises";

import { KafkaOutboxTransport } from "../services/kafka-outbox.transport";
import { publishOutboxBatch } from "../services/outbox-publisher.service";

async function main(): Promise<void> {
  const transferId = process.env.FAILURE_LAB_TRANSFER_ID;

  if (!transferId) {
    throw new Error("FAILURE_LAB_TRANSFER_ID is required");
  }

  const transport = new KafkaOutboxTransport();

  try {
    await transport.connect();

    process.send?.({ type: "PUBLISHER_READY" });

    const startedAt = Date.now();

    while (Date.now() - startedAt < 45_000) {
      const result = await publishOutboxBatch(
        transport,
        1,
        2,
        [transferId],
      );

      if (result.published === 1) {
        process.send?.({
          type: "OUTBOX_ACKNOWLEDGED",
          published: result.published,
          failed: result.failed,
          leaseLost: result.leaseLost,
        });

        return;
      }

      await delay(250);
    }

    throw new Error("Timed out waiting to publish the recovered outbox event");
  } finally {
    await transport.disconnect();
  }
}

main().catch((error: unknown) => {
  process.send?.({
    type: "WORKER_ERROR",
    error: error instanceof Error ? error.message : String(error),
  });

  process.exitCode = 1;
});