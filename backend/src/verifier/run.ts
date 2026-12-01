import { verifierPool } from "../db/verifier-pool";
import { checkAllInvariants } from "./check-all";

async function runVerification(): Promise<void> {
  console.log("\n========================================");
  console.log("       LEDGERLAB INDEPENDENT VERIFIER");
  console.log("========================================\n");

  try {
    const results = await checkAllInvariants();

    for (const result of results) {
      console.log(
        `[${result.status.padEnd(12)}] ${result.invariant} - ${result.name}`,
      );
      console.log(`               ${result.message}\n`);
    }

    const hasFailure = results.some(
      (result) => result.status === "FAIL",
    );

    const hasUnverified = results.some(
      (result) => result.status === "NOT VERIFIED",
    );

    const overallStatus = hasFailure
      ? "FAIL"
      : hasUnverified
        ? "NOT VERIFIED"
        : "PASS";

    console.log("========================================");
    console.log(`OVERALL RESULT: ${overallStatus}`);
    console.log("========================================\n");

    if (overallStatus === "FAIL") {
      process.exitCode = 1;
    } else if (overallStatus === "NOT VERIFIED") {
      process.exitCode = 2;
    }
  } finally {
    await verifierPool.end();
  }
}

runVerification().catch((error: unknown) => {
  console.error("\nVerifier execution failed:", error);
  process.exitCode = 1;
});