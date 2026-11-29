import { pool } from "../db/pool";
import { getReconciliationSnapshot } from "../services/reconciliation-data.service";
import { reconcileBalances } from "../services/reconciliation.service";

async function main(): Promise<void> {
  try {
    const databaseResult = await pool.query<{ name: string }>(
      "SELECT current_database() AS name",
    );

    const databaseName = databaseResult.rows[0]?.name;

    if (databaseName !== "ledgerlab_test") {
      throw new Error(
        `Wrong database: expected ledgerlab_test, connected to ${databaseName}`,
      );
    }

    console.log(`Database verified: ${databaseName}`);

    const snapshot = await getReconciliationSnapshot();
    const result = reconcileBalances(snapshot);

    console.log("\n===== PART 5 RECONCILIATION RESULT =====");
    console.log(`Total accounts: ${result.totalAccounts}`);
    console.log(`Consistent accounts: ${result.consistentAccounts}`);
    console.log(`Issues found: ${result.issues.length}`);

    if (result.issues.length > 0) {
      console.log("\n===== RECONCILIATION ISSUES =====");
      console.log(JSON.stringify(result.issues, null, 2));
      process.exitCode = 1;
    } else {
      console.log("\nRECONCILIATION PASSED");
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("RECONCILIATION FAILED:", error);
  process.exitCode = 1;
});
