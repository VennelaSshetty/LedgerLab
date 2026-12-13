import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";

import { adminPool } from "../helpers/admin-pool";
import {
  cleanupStressFixture,
  createStressFixture,
  startStressServer,
} from "../helpers/transfer-stress-fixtures";
import { executeStressTransfers } from "../helpers/transfer-stress-harness";
import { verifyFailureLabInvariants } from "../helpers/failure-lab-verifier";
import { RecoveryMetrics } from "../../src/failure-lab/recovery-metrics";
import { writeFailureLabReport } from "../../src/failure-lab/html-report";
import { writeIncidentReport } from "../../src/incident-analysis/incident.report-writer";

const suffix = randomUUID().replace(/-/g, "").slice(0, 16);

function startApiWorker(): ChildProcess {
  return spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "src/failure-lab/transfer-crash.worker.ts",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        FAILURE_LAB_PAUSE_BEFORE_TRANSFER_COMMIT: "true",
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
}

function waitForMessage(
  child: ChildProcess,
  expectedType: string,
  timeoutMs = 30_000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(`Timed out waiting for child message: ${expectedType}`),
      );
    }, timeoutMs);

    const onMessage = (message: unknown) => {
      const data = message as Record<string, unknown>;

      if (data.type === "WORKER_ERROR") {
        cleanup();
        reject(new Error(String(data.error)));
        return;
      }

      if (data.type === expectedType) {
        cleanup();
        resolve(data);
      }
    };

    const onExit = (code: number | null, signal: string | null) => {
      cleanup();
      reject(
        new Error(
          `API worker exited before ${expectedType}. Code=${code}, signal=${signal}`,
        ),
      );
    };

    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
    };

    child.on("message", onMessage);
    child.once("exit", onExit);
  });
}

async function terminateWorker(
  child: ChildProcess | undefined,
): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    child.once("exit", () => resolve());

    if (!child.kill()) {
      reject(new Error("Unable to terminate API worker"));
    }
  });
}

describe("Failure Lab: API process crash before transaction commit", () => {
  let fixture:
    | Awaited<ReturnType<typeof createStressFixture>>
    | undefined;

  let server:
    | Awaited<ReturnType<typeof startStressServer>>
    | undefined;

  let apiWorker: ChildProcess | undefined;

  afterAll(async () => {
    await terminateWorker(apiWorker).catch(() => {});
    await server?.close().catch(() => {});

    if (fixture) {
      await cleanupStressFixture(fixture).catch(() => {});
    }
  });

  it(
    "rolls back the entire transfer when the API process dies before COMMIT",
    async () => {
      fixture = await createStressFixture(["100000", "0"]);

      const [senderId, receiverId] = fixture.accountIds;

      const metrics = new RecoveryMetrics();

      const transferRequest = {
        requestId: `api-crash-${suffix}`,
        correlationId: `api-crash-${suffix}`,
        fromAccountId: senderId,
        toAccountId: receiverId,
        amountPaise: "10000",
        idempotencyKey: `api-crash-${suffix}`,
        expectedValidity: "VALID" as const,
      };

      // Start the real API in a separate child process.
      apiWorker = startApiWorker();

      apiWorker.stdout?.on("data", (data) => {
  console.log("[API WORKER]", data.toString());
});

apiWorker.stderr?.on("data", (data) => {
  console.error("[API WORKER ERROR]", data.toString());
});

      const readyMessage = await waitForMessage(
        apiWorker,
        "API_READY",
      );

      const port = Number(readyMessage.port);

      expect(Number.isInteger(port)).toBe(true);
      expect(port).toBeGreaterThan(0);

      console.log("Isolated API child process is ready.");

      // Register the crash-point listener before sending the request.
      const crashPoint = waitForMessage(
        apiWorker,
        "TRANSFER_READY_BEFORE_COMMIT",
      );

      // Send a real HTTP request to the child API.
      // Its database transaction will pause immediately before COMMIT.
const pendingRequest = fetch(
  `http://127.0.0.1:${port}/api/transfers`,
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": transferRequest.idempotencyKey,
      "X-Request-ID": transferRequest.requestId,
      "X-Correlation-ID": transferRequest.correlationId,
    },
    body: JSON.stringify({
      fromAccountId: senderId,
      toAccountId: receiverId,
      amountPaise: transferRequest.amountPaise,
    }),
  },
)
  .then(async (response) => {
    console.log("CHILD API HTTP STATUS:", response.status);
    console.log("CHILD API RESPONSE:", await response.clone().text());
    return response;
  })
  .catch((error) => {
    console.error("CHILD API REQUEST ERROR:", error);
    return null;
  });

      const crashMessage = await crashPoint;

      expect(typeof crashMessage.transferId).toBe("string");

      console.log(
        "All transfer SQL statements executed. PostgreSQL has not committed.",
      );

      // Kill the actual API process while its transaction is still open.
      await terminateWorker(apiWorker);

      console.log("API child process terminated before COMMIT.");

      const recoveryStartedAt = metrics.startRecoveryTimer();

      // The HTTP request must not be treated as a successful response.
      const interruptedResponse = await pendingRequest;

      if (interruptedResponse) {
        expect(interruptedResponse.ok).toBe(false);
      }

      // Confirm that PostgreSQL rolled back every operation.
      const rollbackState = await adminPool.query<{
        transfer_count: string;
        ledger_count: string;
        idempotency_count: string;
        outbox_count: string;
      }>(
        `SELECT
           (
             SELECT COUNT(*)::text
             FROM transfers
             WHERE from_account_id = $1
               AND to_account_id = $2
               AND amount_paise = $3
           ) AS transfer_count,
           (
             SELECT COUNT(*)::text
             FROM ledger_entries
             WHERE account_id = ANY($4::uuid[])
           ) AS ledger_count,
           (
             SELECT COUNT(*)::text
             FROM idempotency_keys
             WHERE user_id = $5
               AND key = $6
           ) AS idempotency_count,
           (
             SELECT COUNT(*)::text
             FROM outbox
             WHERE transfer_id = $7
           ) AS outbox_count`,
        [
          senderId,
          receiverId,
          transferRequest.amountPaise,
          fixture.accountIds,
          fixture.userId,
          transferRequest.idempotencyKey,
          crashMessage.transferId,
        ],
      );

      expect(rollbackState.rows[0]).toEqual({
        transfer_count: "0",
        ledger_count: "0",
        idempotency_count: "0",
        outbox_count: "0",
      });

      const balancesBeforeRetry = await adminPool.query<{
        id: string;
        balance_paise: string;
      }>(
        `SELECT id, balance_paise::text
         FROM accounts
         WHERE id = ANY($1::uuid[])`,
        [fixture.accountIds],
      );

      const balancesBeforeRetryById = new Map(
        balancesBeforeRetry.rows.map((row) => [
          row.id,
          row.balance_paise,
        ]),
      );

      expect(balancesBeforeRetryById.get(senderId)).toBe("100000");
      expect(balancesBeforeRetryById.get(receiverId)).toBe("0");

      console.log(
        "Rollback verified: no transfer, ledger, idempotency, or outbox records remain.",
      );

      // Retry the SAME logical request with the SAME idempotency key.
      // The normal API runs without the crash hook.
      server = await startStressServer();

      const retryResults = await executeStressTransfers(
        [transferRequest],
        server.baseUrl,
        1,
        30_000,
      );

      expect(retryResults).toHaveLength(1);
      expect(retryResults[0].outcome).toBe("SUCCESS");

      metrics.recordOperation(false);
metrics.recordOperation(true);

const recovery = metrics.recordRecovery(
  recoveryStartedAt,
  "Same idempotency-key retry successfully committed",
);

console.log("Recovery:", recovery);
console.log("Availability:", metrics.getAvailabilityStatistics());

// Verify exactly one complete transfer now exists.
const committedTransfer = await adminPool.query<{
  id: string;
}>(
  `SELECT id
   FROM transfers
   WHERE from_account_id = $1
     AND to_account_id = $2
     AND amount_paise = $3`,
  [senderId, receiverId, transferRequest.amountPaise],
);

expect(committedTransfer.rows).toHaveLength(1);

const committedTransferId = committedTransfer.rows[0].id;

const finalState = await adminPool.query<{
  transfer_count: string;
  ledger_count: string;
  idempotency_count: string;
  outbox_count: string;
}>(
  `SELECT
     (
       SELECT COUNT(*)::text
       FROM transfers
       WHERE id = $1
     ) AS transfer_count,
     (
       SELECT COUNT(*)::text
       FROM ledger_entries
       WHERE transfer_id = $1
     ) AS ledger_count,
     (
       SELECT COUNT(*)::text
       FROM idempotency_keys
       WHERE user_id = $2
         AND key = $3
     ) AS idempotency_count,
     (
       SELECT COUNT(*)::text
       FROM outbox
       WHERE transfer_id = $1
     ) AS outbox_count`,
  [
    committedTransferId,
    fixture.userId,
    transferRequest.idempotencyKey,
  ],
);

expect(finalState.rows[0]).toEqual({
  transfer_count: "1",
  ledger_count: "2",
  idempotency_count: "1",
  outbox_count: "1",
});

      const finalBalances = await adminPool.query<{
        id: string;
        balance_paise: string;
      }>(
        `SELECT id, balance_paise::text
         FROM accounts
         WHERE id = ANY($1::uuid[])`,
        [fixture.accountIds],
      );

      const finalBalanceById = new Map(
        finalBalances.rows.map((row) => [
          row.id,
          row.balance_paise,
        ]),
      );

      expect(finalBalanceById.get(senderId)).toBe("90000");
      expect(finalBalanceById.get(receiverId)).toBe("10000");
      
      const invariantResults = await verifyFailureLabInvariants();

await writeFailureLabReport({
  scenario: "API Crash",
  baseline: "API processing transfer requests normally",
  fault: "API process terminated before database COMMIT",
  recovery: "API restarted and same idempotency-key retry committed successfully",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});

await writeIncidentReport({
  scenario: "api-crash",
  baseline: "API processing transfer requests normally",
  fault: "API process terminated before database COMMIT",
  recovery: "API restarted and same idempotency-key retry committed successfully",
  recoveryTimeMs: recovery.recoveryTimeMs,
  confirmedBy: recovery.confirmedBy,
  availability: metrics.getAvailabilityStatistics(),
  invariants: invariantResults,
});

      console.log(
        "Scenario 6 passed: API process crashed before COMMIT, PostgreSQL rolled back the transaction, and retry created exactly one complete transfer.",
      );
    },
    120_000,
  );
});