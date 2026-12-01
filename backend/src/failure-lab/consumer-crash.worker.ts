import { createAccountTransferConsumer } from "../services/account-transfer.consumer";
import { handleAccountStatementEvent } from "../services/account-statement.handler";

async function main(): Promise<void> {
  const consumer = createAccountTransferConsumer(
    handleAccountStatementEvent,
  );

  await consumer.start();

  process.send?.({
    type: "CONSUMER_READY",
  });
}

main().catch((error: unknown) => {
  process.send?.({
    type: "WORKER_ERROR",
    error: error instanceof Error ? error.message : String(error),
  });

  process.exitCode = 1;
});