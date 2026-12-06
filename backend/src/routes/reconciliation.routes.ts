
import { Router } from "express";
import { getReconciliationSnapshot } from "../services/reconciliation-data.service";
import {
  reconcileBalances,
  type ReconciliationIssueCode,
} from "../services/reconciliation.service";

const router = Router();

const issueGroups: Record<string, ReconciliationIssueCode[]> = {
  missingProjections: ["MISSING_PROJECTION"],
  cachedBalanceMismatch: [
    "MISSING_CACHED_BALANCE",
    "CACHED_BALANCE_MISMATCH",
    "UNEXPECTED_CACHED_RECORD",
  ],
  projectionMismatch: [
    "PROJECTION_BALANCE_MISMATCH",
    "PROJECTION_AHEAD",
    "UNEXPECTED_PROJECTION_RECORD",
  ],
  projectionLag: ["PROJECTION_LAG"],
  invalidLedgerEntries: [
    "MISSING_OPENING_BALANCE",
    "INVALID_LEDGER_BALANCE",
  ],
};

router.post("/run", async (_req, res) => {
  try {
    const snapshot = await getReconciliationSnapshot();
    const result = reconcileBalances(snapshot);

    const accountsWithIssues = new Set(
      result.issues.map((issue) => issue.accountId)
    ).size;

    const issueBreakdown = Object.fromEntries(
      Object.entries(issueGroups).map(([group, codes]) => [
        group,
        result.issues.filter((issue) => codes.includes(issue.code)).length,
      ])
    );

    return res.status(200).json({
      status: result.issues.length === 0 ? "CONSISTENT" : "ISSUES_DETECTED",
      runAt: new Date().toISOString(),
      totalAccounts: result.totalAccounts,
      consistentAccounts: result.consistentAccounts,
      accountsWithIssues,
      issueCount: result.issues.length,
      issueBreakdown,
      issues: result.issues,
    });
  } catch (error) {
    console.error("Reconciliation execution error:", error);

    return res.status(503).json({
      error: {
        code: "RECONCILIATION_UNAVAILABLE",
        message: "Unable to complete reconciliation.",
      },
    });
  }
});

export default router;
