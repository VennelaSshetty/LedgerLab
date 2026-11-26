
import { KafkaOutboxTransport } from "./kafka-outbox.transport";
import { publishOutboxBatch } from "./outbox-publisher.service";

const POLL_INTERVAL_MS = 1000;
const BATCH_SIZE = 10;
const LEASE_SECONDS = 30;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function startOutboxPublisherRunner() {
  const transport = new KafkaOutboxTransport();

  let running = true;

  const run = async (): Promise<void> => {
    while (running) {
      try {
        // Connect before attempting to publish.
        // If Kafka is unavailable, retry on the next iteration.
        await transport.connect();

        const result = await publishOutboxBatch(
          transport,
          BATCH_SIZE,
          LEASE_SECONDS,
        );

        if (result.published > 0 || result.failed > 0) {
          console.log("Outbox publishing result:", result);
        }
      } catch (error) {
        console.error("Outbox publisher error:", error);
      }

      if (running) {
        await delay(POLL_INTERVAL_MS);
      }
    }
  };

  const loopPromise = run();

  return {
    async stop(): Promise<void> {
      running = false;

      // Wait for the current publishing iteration to finish.
      await loopPromise;

      await transport.disconnect();
      console.log("Outbox publisher stopped");
    },
  };
}
