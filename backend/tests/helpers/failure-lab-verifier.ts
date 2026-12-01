import { checkAllInvariants } from "../../src/verifier/check-all";
import type { VerificationResult } from "../../src/verifier/check-all";

export async function verifyFailureLabInvariants(): Promise<VerificationResult[]> {
  const results = await checkAllInvariants();

  console.log("\n===== POST-RECOVERY INVARIANT CHECK =====");

  for (const result of results) {
    console.log(
      `[${result.status}] ${result.invariant} - ${result.name}: ${result.message}`,
    );
  }

  const unsuccessful = results.filter(
    (result) => result.status !== "PASS",
  );

  if (unsuccessful.length > 0) {
    throw new Error(
      `Post-recovery verification failed: ${unsuccessful
        .map((result) => `${result.invariant}=${result.status}`)
        .join(", ")}`,
    );
  }

  console.log("All six invariants PASSED after recovery.\n");

  return results;
}