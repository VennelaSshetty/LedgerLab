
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

describe("Failure Lab: database latency", () => {
  it("completes a transfer under injected PostgreSQL latency and cleans up the fault", async () => {
    const controller = new FaultController({ enabled: true });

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

      try {
        results = await executeStressTransfers(
          [transfer],
          server.baseUrl,
          1,
          30_000,
        );
      } finally {
        await controller.removeFault(fault.id);
        console.log("PostgreSQL latency fault removed.");
      }

      expect(results).toHaveLength(1);
      expect(results[0].outcome).toBe("SUCCESS");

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

      console.log("Scenario 1 passed: transfer completed under database latency.");
    } finally {
      await controller.cleanup();
      await server?.close();
      await cleanupStressFixture(fixture);
    }
  });
});
