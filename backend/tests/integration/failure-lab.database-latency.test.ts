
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

describe("Failure Lab: database latency", () => {
  it("completes a transfer under injected PostgreSQL latency and cleans up the fault", async () => {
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
        requestId: "failure-lab-db-latency-request",
        correlationId: "failure-lab-db-latency-correlation",
        fromAccountId: senderId,
        toAccountId: receiverId,
        amountPaise: "10000",
        idempotencyKey: "failure-lab-db-latency-key",
        expectedValidity: "VALID",
      };

      console.log("Injecting 200ms PostgreSQL upstream latency...");

      const fault = await controller.injectLatency(
        "ledgerlab-postgres",
        "upstream",
        200,
      );

     let results;
let recovery: { recoveryTimeMs: number; confirmedBy: string } | undefined;

try {
        results = await executeStressTransfers(
          [transfer],
          server.baseUrl,
          1,
          30_000,
        );
      } finally {
       const recoveryStartedAt = metrics.startRecoveryTimer();

await controller.removeFault(fault.id);
recovery = metrics.recordRecovery(
  recoveryStartedAt,
  "PostgreSQL latency fault removed",
);

console.log("PostgreSQL latency fault removed.");
console.log("Recovery time:", recovery);
      }

      expect(results).toHaveLength(1);

      console.log(
  "DATABASE LATENCY TRANSFER RESULT:",
  JSON.stringify(results, null, 2)
);

      expect(results[0].outcome).toBe("SUCCESS");

      metrics.recordOperation(results[0].outcome === "SUCCESS");

console.log("Availability:", metrics.getAvailabilityStatistics());

      // Verify through the direct admin connection, not the application proxy.
      const balances = await adminPool.query<{
        id: string;
        balance_paise: string;
      }>(
        `SELECT id, balance_paise::text
         FROM accounts
         WHERE id = ANY($1::uuid[])
         ORDER BY id`,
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

      if (!recovery) {
  throw new Error("Database latency recovery was not recorded");
}

      const invariantResults = await verifyFailureLabInvariants();

await writeFailureLabReport({
  scenario: "Database Latency",
  baseline: "PostgreSQL operating with normal response latency",
  fault: "Artificial database latency injected through Toxiproxy",
  recovery: "Database latency fault removed",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});

await writeIncidentReport({
  scenario: "database-latency",
  baseline: "PostgreSQL operating with normal response latency",
  fault: "Artificial database latency injected through Toxiproxy",
  recovery: "Database latency fault removed",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});
      console.log("Scenario 1 passed: transfer completed under database latency.");
    } finally {
      await controller.cleanup();
      await server?.close();
      await cleanupStressFixture(fixture);
    }
  });
});
