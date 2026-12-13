
import { useCallback, useEffect, useState } from "react";

type LedgerEntry = {
  id: string;
  transfer_id: string;
  account_id: string;
  entry_type: "DEBIT" | "CREDIT";
  amount_paise: string;
  created_at: string;
  entry_sequence: string;
};

type LedgerResponse = {
  count: number;
  transferCount: number;
  debitCount: number;
  creditCount: number;
  totals: {
    debitPaise: string;
    creditPaise: string;
  };
  limit: number;
  offset: number;
  entries: LedgerEntry[];
};

const PAGE_SIZE = 50;

function formatRupees(amountPaise: string): string {
  const amount = BigInt(amountPaise);
  const rupees = amount / 100n;
  const paise = (amount % 100n).toString().padStart(2, "0");

  return `₹${rupees.toLocaleString("en-IN")}.${paise}`;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
}

export default function LedgerExplorerPage() {
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<LedgerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const fetchLedger = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    setError("");

    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE),
        search: search.trim(),
      });

      const response = await fetch(`/api/ledger?${params}`);

      if (!response.ok) {
        throw new Error(`Ledger API returned HTTP ${response.status}`);
      }

      const result: LedgerResponse = await response.json();

      setData(result);
      setEntries(result.entries);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to retrieve ledger entries."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, search]);

  useEffect(() => {
    void fetchLedger();
  }, [fetchLedger]);

  const totalPages = Math.ceil((data?.count ?? 0) / PAGE_SIZE);
  const debit = data?.totals.debitPaise ?? "0";
  const credit = data?.totals.creditPaise ?? "0";
  const balanced = BigInt(debit) === BigInt(credit);

  const changeSearch = (value: string) => {
    setSearch(value);
    setPage(0);
  };

  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">LEDGER & ACCOUNTING</div>
          <h1>Ledger Explorer</h1>
          <p className="page-description">
            Inspect the debit and credit entries behind every transfer.
          </p>
        </div>

        <div className="balance-status">
          <span
            className={`status-dot ${
              data?.count
                ? balanced ? "live" : "danger"
                : "neutral"
            }`}
          />
          <div>
            <strong>
              {data?.count
                ? balanced ? "Books balance" : "Books mismatch"
                : "Ledger status"}
            </strong>
            <span>
              {loading
                ? "Loading ledger..."
                : error
                  ? "Verification unavailable"
                  : data?.count
                    ? balanced
                      ? "Debit equals credit"
                      : "Debit does not equal credit"
                    : "No entries found"}
            </span>
          </div>
        </div>
      </section>

      <section className="ledger-panel">
        <div className="ledger-toolbar">
          <div>
            <h2>All ledger entries</h2>
            <p className="transfer-subtitle">
              {data?.count ?? 0} entries across {data?.transferCount ?? 0} transfers
            </p>
          </div>

          <div className="ledger-controls">
            <input
              className="ledger-search"
              type="text"
              placeholder="Search by transfer ID..."
              value={search}
              onChange={(event) => changeSearch(event.target.value)}
            />

            <button
              type="button"
              className="secondary-button ledger-refresh"
              onClick={() => void fetchLedger(true)}
              disabled={loading || refreshing}
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {error && (
          <div className="ledger-error">
            <strong>Unable to load ledger</strong>
            <p>{error}</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => void fetchLedger(true)}
              disabled={refreshing}
            >
              Try again
            </button>
          </div>
        )}

        <div className="ledger-summary">
          <div>
            <span>Matching entries</span>
            <strong>{data?.count ?? 0}</strong>
          </div>
          <div>
            <span>Transfers</span>
            <strong>{data?.transferCount ?? 0}</strong>
          </div>
          <div>
            <span>Debit entries</span>
            <strong>{data?.debitCount ?? 0}</strong>
          </div>
          <div>
            <span>Credit entries</span>
            <strong>{data?.creditCount ?? 0}</strong>
          </div>
        </div>

        <div className="ledger-table-wrapper">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Sequence</th>
                <th>Transfer ID</th>
                <th>Account ID</th>
                <th>Entry type</th>
                <th>Debit</th>
                <th>Credit</th>
                <th>Timestamp</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="ledger-empty">
                    Loading ledger entries...
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan={7} className="ledger-empty">
                    Ledger data unavailable.
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="ledger-empty">
                    <strong>
                      {search
                        ? "No matching ledger entries"
                        : "No ledger entries available"}
                    </strong>
                    <p>
                      {search
                        ? "Try another transfer ID or clear your search."
                        : "Entries will appear here when transfers are recorded."}
                    </p>
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="ledger-sequence">
                      #{entry.entry_sequence}
                    </td>
                    <td className="ledger-id">{entry.transfer_id}</td>
                    <td className="ledger-id">{entry.account_id}</td>
                    <td>
                      <span
                        className={`ledger-entry-badge ${
                          entry.entry_type === "DEBIT"
                            ? "debit-badge"
                            : "credit-badge"
                        }`}
                      >
                        {entry.entry_type}
                      </span>
                    </td>
                    <td className="ledger-debit">
                      {entry.entry_type === "DEBIT"
                        ? formatRupees(entry.amount_paise)
                        : "—"}
                    </td>
                    <td className="ledger-credit">
                      {entry.entry_type === "CREDIT"
                        ? formatRupees(entry.amount_paise)
                        : "—"}
                    </td>
                    <td className="ledger-date">
                      {formatDate(entry.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="ledger-pagination">
          <span>
            {data?.count
              ? `Showing ${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + entries.length} of ${data.count}`
              : "Showing 0 entries"}
          </span>

          <div>
            <button
              type="button"
              className="secondary-button"
              disabled={page === 0 || loading}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </button>

            <span>
              Page {totalPages === 0 ? 0 : page + 1} of {totalPages}
            </span>

            <button
              type="button"
              className="secondary-button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </button>
          </div>
        </div>

        <div className="ledger-totals">
          <strong>Matching totals</strong>
          <span>Debit: {formatRupees(debit)}</span>
          <span>Credit: {formatRupees(credit)}</span>
        </div>

        <div className="ledger-verification">
          <span
            className={`status-dot ${
              data?.count
                ? balanced ? "live" : "danger"
                : "neutral"
            }`}
          />
          <span>
            {loading
              ? "Calculating debit / credit verification..."
              : error
                ? "Debit / credit verification unavailable"
                : !data?.count
                  ? "No entries available for verification"
                  : balanced
                    ? "Verified: total debits equal total credits"
                    : "Warning: total debits do not equal total credits"}
          </span>
        </div>

        <div className="ledger-journey">
          <span>TRANSFER PROCESSING PIPELINE</span>
          <p>
            API <span>→</span> Outbox <span>→</span> Kafka{" "}
            <span>→</span> Consumer <span>→</span> Projection
          </p>
        </div>
      </section>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Ledger Explorer · Live API integration</span>
      </footer>
    </>
  );
}
