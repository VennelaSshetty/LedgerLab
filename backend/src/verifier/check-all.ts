import { verifyI1TotalMoney } from "./checks/i1-total-money";
import { verifyI2DebitCredit } from "./checks/i2-debit-credit";
import { verifyI3NoNegativeBalances } from "./checks/i3-no-negative-balances";
import { verifyI4ExactlyOnce } from "./checks/i4-exactly-once";
import { verifyI5NoPartialTransfers } from "./checks/i5-no-partial-transfers";
import { verifyI6ProjectionConsistency } from "./checks/i6-projection-consistency";

export type CheckStatus = "PASS" | "FAIL" | "NOT VERIFIED";

export interface VerificationResult {
  invariant: string;
  name: string;
  status: CheckStatus;
  message: string;
}

export async function checkAllInvariants(): Promise<VerificationResult[]> {
  return Promise.all([
    verifyI1TotalMoney(),
    verifyI2DebitCredit(),
    verifyI3NoNegativeBalances(),
    verifyI4ExactlyOnce(),
    verifyI5NoPartialTransfers(),
    verifyI6ProjectionConsistency(),
  ]);
}