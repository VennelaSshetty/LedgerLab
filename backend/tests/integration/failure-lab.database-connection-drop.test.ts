import { describe, expect, it } from "vitest";

import { FaultController } from "../../src/failure-lab/fault.controller";
import { adminPool } from "../helpers/admin-pool";
import {
  cleanupStressFixture,
  createStressFixture,
  startStressServer,
} from "../helpers/transfer-stress-fixtures";
import { executeStressTransfers } from "../helpers/transfer-stress-harness";
import type { WorkloadTransfer } from "../../src/workload/types";
import { verifyFailureLabInvariants } from "../helpers/failure-lab-verifier";
import { RecoveryMetrics } from "../../src/failure-lab/recovery-metrics";
import { writeFailureLabReport } from "../../src/failure-lab/html-report";
import { writeIncidentReport } from "../../src/incident-analysis/incident.report-writer";

describe("Failure Lab: database connection drops", () => {
  it("recovers after a PostgreSQL connection reset without duplicating a transfer", async () => {
    const controller = new FaultController({ enabled: true });
    const metrics = new RecoveryMetrics();
    const fixture = await createStressFixture([
      "100000",
      "0",
    ]);

    let server: Awaited<ReturnType<typeof startStressServer>> | undefined;

    try {
      server = await startStressServer();

      const [senderId, receiverId] = fixture.accountIds;

      const transfer: WorkloadTransfer = {
        requestId: "failure-lab-db-reset-request",
        correlationId: "failure-lab-db-reset-correlation",
        fromAccountId: senderId,
        toAccountId: receiverId,
        amountPaise: "10000",
        idempotencyKey: "failure-lab-db-reset-key",
        expectedValidity: "VALID",
      };

      console.log("Injecting PostgreSQL reset_peer fault...");

      const fault = await controller.injectResetPeer(
        "ledgerlab-postgres",
        "upstream",
      );

      let firstAttempt;
      const recoveryStartedAt = metrics.startRecoveryTimer();

      try {
        firstAttempt = await executeStressTransfers(
          [transfer],
          server.baseUrl,
          1,
          30_000,
        );

        console.log(
          "Result while database connection was disrupted:",
          firstAttempt[0],
        );
     } finally {
  await controller.removeFault(fault.id);
  console.log("PostgreSQL connection-reset fault removed.");
}

      expect(firstAttempt).toHaveLength(1);

      // The injected reset must prevent the first attempt from reporting success.
      expect(firstAttempt[0].outcome).not.toBe("SUCCESS");

      console.log("Retrying the same logical transfer with the same idempotency key...");

      const retryResults = await executeStressTransfers(
        [transfer],
        server.baseUrl,
        1,
        30_000,
      );

      expect(retryResults).toHaveLength(1);
      expect(retryResults[0].outcome).toBe("SUCCESS");
      
      metrics.recordOperation(firstAttempt[0].outcome === "SUCCESS");
metrics.recordOperation(retryResults[0].outcome === "SUCCESS");

const recovery = metrics.recordRecovery(
  recoveryStartedAt,
  "same idempotency-key retry succeeded",
);

console.log("Recovery:", recovery);
console.log("Availability:", metrics.getAvailabilityStatistics());
      // Verify using the direct admin connection, bypassing Toxiproxy.
      const balances = await adminPool.query<{
        id: string;
        balance_paise: string;
      }>(
        `SELECT id, balance_paise::text
         FROM accounts
         WHERE id = ANY($1::uuid[])`,
        [fixture.accountIds],
      );

      const balanceById = new Map(
        balances.rows.map((row) => [
          row.id,
          row.balance_paise,
        ]),
      );

      expect(balanceById.get(senderId)).toBe("90000");
      expect(balanceById.get(receiverId)).toBe("10000");

      const transferCount = await adminPool.query<{
        count: string;
      }>(
        `SELECT COUNT(*)::text AS count
         FROM transfers
         WHERE from_account_id = $1
           AND to_account_id = $2`,
        [senderId, receiverId],
      );

      expect(transferCount.rows[0].count).toBe("1");
      const invariantResults = await verifyFailureLabInvariants();

await writeFailureLabReport({
  scenario: "Database Connection Drop",
  baseline: "Database connections available and transfers operational",
  fault: "Database connection interrupted during a transfer",
  recovery: "Connection restored and same idempotency-key retry committed",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});

await writeIncidentReport({
  scenario: "database-connection-drop",
  baseline: "Database connections available and transfers operational",
  fault: "Database connection interrupted during a transfer",
  recovery: "Connection restored and same idempotency-key retry committed",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});
      console.log(
        "Scenario 2 passed: database connection recovered and exactly one transfer was committed.",
      );
    } finally {
      await controller.cleanup();
      await server?.close();
      await cleanupStressFixture(fixture);
    }
  });
});