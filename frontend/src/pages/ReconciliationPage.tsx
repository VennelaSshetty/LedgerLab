
import { useState } from "react";

type IssueCode =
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

type ReconciliationIssue = {
  code: IssueCode;
  accountId: string;
  expectedBalancePaise?: string;
  actualBalancePaise?: string;
  differencePaise?: string;
  details?: string;
};

type ReconciliationResponse = {
  status: "CONSISTENT" | "ISSUES_DETECTED";
  runAt: string;
  totalAccounts: number;
  consistentAccounts: number;
  accountsWithIssues: number;
  issueCount: number;
  issueBreakdown: {
    missingProjections: number;
    cachedBalanceMismatch: number;
    projectionMismatch: number;
    projectionLag: number;
    invalidLedgerEntries: number;
  };
  issues: ReconciliationIssue[];
};

const issueTypes = [
  { key: "missingProjections", label: "Missing projections" },
  { key: "cachedBalanceMismatch", label: "Cached balance mismatch" },
  { key: "projectionMismatch", label: "Projection mismatch" },
  { key: "projectionLag", label: "Projection lag" },
  { key: "invalidLedgerEntries", label: "Invalid ledger entries" },
] as const;

function formatRupees(value?: string): string {
  if (value === undefined) return "—";

  const amount = BigInt(value);
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const rupees = absolute / 100n;
  const paise = (absolute % 100n).toString().padStart(2, "0");

  return `${negative ? "-" : ""}₹${rupees.toLocaleString("en-IN")}.${paise}`;
}

function formatTimestamp(value: string): string {
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
}

function readableIssue(code: IssueCode): string {
  return code
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
}

export default function ReconciliationPage() {
  const [result, setResult] = useState<ReconciliationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showIssueLog, setShowIssueLog] = useState(true);

  async function runReconciliation() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/reconciliation/run", {
        method: "POST",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error?.message || "Reconciliation could not be completed."
        );
      }

      setResult(data as ReconciliationResponse);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to reconciliation API."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">LEDGER INTEGRITY</div>
          <h1>Reconciliation</h1>
          <p className="page-description">
            Verify that account balances and projections agree with the ledger.
          </p>
        </div>

        <div className="balance-status">
          <span
            className={`status-dot ${
              !result ? "neutral" : result.status === "CONSISTENT" ? "live" : "danger"
            }`}
          />
          <div>
            <strong>Reconciliation status</strong>
            <span>
              {loading
                ? "Running verification..."
                : error
                  ? "Verification failed"
                  : !result
                    ? "Awaiting first run"
                    : result.status === "CONSISTENT"
                      ? "All accounts consistent"
                      : "Issues detected"}
            </span>
          </div>
        </div>
      </section>

      {error && (
        <div className="error-banner">
          <span>!</span>
          <div>
            <strong>Reconciliation failed</strong>
            <p>{error}</p>
          </div>
        </div>
      )}

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Reconciliation summary</h2>
            <p>Results from the latest reconciliation run</p>
          </div>

          <button
            className="primary-button"
            type="button"
            onClick={runReconciliation}
            disabled={loading}
          >
            {loading ? "Running..." : "Run reconciliation"}
          </button>
        </div>

        <div className="reconciliation-metrics">
          <article className="metric-card">
            <span className="metric-label">Accounts checked</span>
            <div className="metric-value-row">
              <span className="metric-value">{result?.totalAccounts ?? "—"}</span>
            </div>
            <p className="metric-description">Total accounts inspected</p>
          </article>

          <article className="metric-card">
            <span className="metric-label">Consistent accounts</span>
            <div className="metric-value-row">
              <span className="metric-value">
                {result?.consistentAccounts ?? "—"}
              </span>
            </div>
            <p className="metric-description">Accounts passing verification</p>
          </article>

          <article className="metric-card">
            <span className="metric-label">Issues detected</span>
            <div className="metric-value-row">
              <span className="metric-value">{result?.issueCount ?? "—"}</span>
            </div>
            <p className="metric-description">
              {result
                ? `${result.accountsWithIssues} accounts affected`
                : "Discrepancies requiring inspection"}
            </p>
          </article>

          <article className="metric-card">
            <span className="metric-label">Last reconciliation</span>
            <div className="metric-value-row">
              <span className="metric-value" style={{ fontSize: "17px" }}>
                {result ? formatTimestamp(result.runAt) : "—"}
              </span>
            </div>
            <p className="metric-description">
              {result ? "Latest completed run" : "No run connected"}
            </p>
          </article>
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Issue breakdown</h2>
            <p>Categories checked by the reconciliation engine</p>
          </div>
        </div>

        <div className="reconciliation-issues">
          {issueTypes.map((issue) => (
            <div className="reconciliation-issue" key={issue.key}>
              <span>{issue.label}</span>
              <strong>
                {result ? result.issueBreakdown[issue.key] : "—"}
              </strong>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Reconciliation issues</h2>
            <p>
              {result
                ? `${result.issues.length} discrepancies found`
                : "Inspect account-level discrepancies"}
            </p>
          </div>

          <button
            type="button"
            className="secondary-button"
            onClick={() => setShowIssueLog((previous) => !previous)}
          >
            {showIssueLog ? "Hide issue log" : "Show issue log"}
          </button>
        </div>

        {showIssueLog && (
          <div className="invariant-panel reconciliation-table-panel">
            <div className="reconciliation-table-wrapper">
              <table className="reconciliation-table">
                <thead>
                  <tr>
                    <th>Account ID</th>
                    <th>Issue type</th>
                    <th>Expected</th>
                    <th>Actual</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {!result ? (
                    <tr>
                      <td colSpan={5} className="reconciliation-empty">
                        <span className="status-dot neutral" />
                        <strong>No reconciliation results available</strong>
                        <p>Run reconciliation to inspect actual account discrepancies.</p>
                      </td>
                    </tr>
                  ) : result.issues.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="reconciliation-empty">
                        <span className="status-dot live" />
                        <strong>No reconciliation issues found</strong>
                        <p>All checked accounts passed the current verification.</p>
                      </td>
                    </tr>
                  ) : (
                    result.issues.map((issue, index) => (
                      <tr key={`${issue.accountId}-${issue.code}-${index}`}>
                        <td title={issue.accountId}>
                          {issue.accountId}
                        </td>
                        <td>
                          <strong>{readableIssue(issue.code)}</strong>
                          {issue.details && (
                            <p className="reconciliation-issue-detail">
                              {issue.details}
                            </p>
                          )}
                        </td>
                        <td>{formatRupees(issue.expectedBalancePaise)}</td>
                        <td>{formatRupees(issue.actualBalancePaise)}</td>
                        <td>
                          <span className="reconciliation-failed">
                            Mismatch
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>
          Reconciliation · {result ? "Live API integration" : "Awaiting run"}
        </span>
      </footer>
    </>
  );
}
