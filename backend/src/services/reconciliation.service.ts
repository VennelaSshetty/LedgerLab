
import type {
  LedgerDerivedBalance,
} from "./ledger-balance.service";

import type {
  CachedAccountBalance,
  AccountProjectionBalance,
  ReconciliationSnapshot,
} from "./reconciliation-data.service";

const MAX_BIGINT = 9_223_372_036_854_775_807n;

export type ReconciliationIssueCode =
  | "MISSING_OPENING_BALANCE"
  | "INVALID_LEDGER_BALANCE"
  | "MISSING_CACHED_BALANCE"
  | "CACHED_BALANCE_MISMATCH"
  | "MISSING_PROJECTION"
  | "PROJECTION_BALANCE_MISMATCH"
  | "PROJECTION_LAG"
  | "PROJECTION_AHEAD"
  | "UNEXPECTED_CACHED_RECORD"
  | "UNEXPECTED_PROJECTION_RECORD";

export interface ReconciliationIssue {
  code: ReconciliationIssueCode;
  accountId: string;
  expectedBalancePaise?: string;
  actualBalancePaise?: string;
  differencePaise?: string;
  details?: string;
}

export interface ReconciliationResult {
  totalAccounts: number;
  consistentAccounts: number;
  issues: ReconciliationIssue[];
}

function addBalanceComparison(
  issues: ReconciliationIssue[],
  accountId: string,
  expected: string,
  actual: string,
  mismatchCode: "CACHED_BALANCE_MISMATCH" | "PROJECTION_BALANCE_MISMATCH",
): void {
  const expectedValue = BigInt(expected);
  const actualValue = BigInt(actual);

  if (expectedValue !== actualValue) {
    issues.push({
      code: mismatchCode,
      accountId,
      expectedBalancePaise: expected,
      actualBalancePaise: actual,
      differencePaise: (actualValue - expectedValue).toString(),
    });
  }
}

export function reconcileBalances(
  snapshot: ReconciliationSnapshot,
): ReconciliationResult {
  const ledger = snapshot.ledgerBalances;
  const cached = snapshot.cachedBalances;
  const projections = snapshot.projectionBalances;

  let l = 0;
  let c = 0;
  let p = 0;

  let totalAccounts = 0;
  let consistentAccounts = 0;

  const issues: ReconciliationIssue[] = [];

  while (
    l < ledger.length ||
    c < cached.length ||
    p < projections.length
  ) {
    // Find the smallest next account ID across all three datasets.
    let accountId: string | undefined;

    if (l < ledger.length) {
      accountId = ledger[l].accountId;
    }

    if (
      c < cached.length &&
      (accountId === undefined || cached[c].accountId < accountId)
    ) {
      accountId = cached[c].accountId;
    }

    if (
      p < projections.length &&
      (accountId === undefined || projections[p].accountId < accountId)
    ) {
      accountId = projections[p].accountId;
    }

    if (accountId === undefined) {
      break;
    }

    const ledgerRow: LedgerDerivedBalance | undefined =
      l < ledger.length && ledger[l].accountId === accountId
        ? ledger[l++]
        : undefined;

    const cachedRow: CachedAccountBalance | undefined =
      c < cached.length && cached[c].accountId === accountId
        ? cached[c++]
        : undefined;

    const projectionRow: AccountProjectionBalance | undefined =
      p < projections.length &&
      projections[p].accountId === accountId
        ? projections[p++]
        : undefined;

    totalAccounts++;

    const issueCountBefore = issues.length;

    if (!ledgerRow) {
      if (cachedRow) {
        issues.push({
          code: "UNEXPECTED_CACHED_RECORD",
          accountId,
          details: "Cached balance has no corresponding account record.",
        });
      }

      if (projectionRow) {
        issues.push({
          code: "UNEXPECTED_PROJECTION_RECORD",
          accountId,
          details: "Projection has no corresponding account record.",
        });
      }

      continue;
    }

    if (!ledgerRow.openingBalancePaise) {
      issues.push({
        code: "MISSING_OPENING_BALANCE",
        accountId,
        details: "Cannot independently calculate the expected balance.",
      });
    }

    const expected = ledgerRow.expectedBalancePaise;

    if (expected !== null) {
      const expectedValue = BigInt(expected);

      if (expectedValue < 0n || expectedValue > MAX_BIGINT) {
        issues.push({
          code: "INVALID_LEDGER_BALANCE",
          accountId,
          expectedBalancePaise: expected,
          details: "Ledger-derived balance is outside the valid BIGINT balance range.",
        });
      }
    }

    if (!cachedRow) {
      issues.push({
        code: "MISSING_CACHED_BALANCE",
        accountId,
      });
    } else if (
      expected !== null &&
      BigInt(expected) >= 0n &&
      BigInt(expected) <= MAX_BIGINT
    ) {
      addBalanceComparison(
        issues,
        accountId,
        expected,
        cachedRow.cachedBalancePaise,
        "CACHED_BALANCE_MISMATCH",
      );
    }

    if (!projectionRow) {
      // Accounts with no ledger entries have not necessarily
      // needed projection initialization yet.
      if (ledgerRow.ledgerEntryCount !== "0") {
        issues.push({
          code: "MISSING_PROJECTION",
          accountId,
          details: "Account has ledger entries but no balance projection.",
        });
      }
    } else {
      if (
        expected !== null &&
        BigInt(expected) >= 0n &&
        BigInt(expected) <= MAX_BIGINT
      ) {
        addBalanceComparison(
          issues,
          accountId,
          expected,
          projectionRow.projectionBalancePaise,
          "PROJECTION_BALANCE_MISMATCH",
        );
      }

      const latestSequence = BigInt(ledgerRow.latestEntrySequence);
      const projectedSequence = BigInt(
        projectionRow.lastEntrySequence,
      );

      if (projectedSequence < latestSequence) {
        issues.push({
          code: "PROJECTION_LAG",
          accountId,
          details:
            `Projection sequence ${projectedSequence} is behind ledger sequence ${latestSequence}.`,
        });
      } else if (projectedSequence > latestSequence) {
        issues.push({
          code: "PROJECTION_AHEAD",
          accountId,
          details:
            `Projection sequence ${projectedSequence} is ahead of ledger sequence ${latestSequence}.`,
        });
      }
    }

    if (issues.length === issueCountBefore) {
      consistentAccounts++;
    }
  }

  return {
    totalAccounts,
    consistentAccounts,
    issues,
  };
}
