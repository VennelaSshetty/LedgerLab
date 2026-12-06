
import { useCallback, useEffect, useMemo, useState } from "react";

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
  entries: LedgerEntry[];
};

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
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const fetchLedger = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setError("");

    try {
      const response = await fetch("/api/ledger");

      if (!response.ok) {
        throw new Error(`Ledger API returned HTTP ${response.status}`);
      }

      const data: LedgerResponse = await response.json();

      setEntries(data.entries);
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
  }, []);

  useEffect(() => {
    void fetchLedger();
  }, [fetchLedger]);

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return entries;

    return entries.filter((entry) =>
      entry.transfer_id.toLowerCase().includes(query)
    );
  }, [entries, search]);

  const totals = useMemo(() => {
    let debit = 0n;
    let credit = 0n;

    for (const entry of filteredEntries) {
      if (entry.entry_type === "DEBIT") {
        debit += BigInt(entry.amount_paise);
      } else {
        credit += BigInt(entry.amount_paise);
      }
    }

    return {
      debit,
      credit,
      balanced: debit === credit,
    };
  }, [filteredEntries]);

  const uniqueTransfers = useMemo(
    () => new Set(filteredEntries.map((entry) => entry.transfer_id)).size,
    [filteredEntries]
  );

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
              filteredEntries.length > 0
                ? totals.balanced
                  ? "live"
                  : "danger"
                : "neutral"
            }`}
          />
          <div>
            <strong>
              {filteredEntries.length > 0
                ? totals.balanced
                  ? "Books balance"
                  : "Books mismatch"
                : "Ledger status"}
            </strong>
            <span>
              {loading
                ? "Loading ledger..."
                : error
                  ? "Verification unavailable"
                  : filteredEntries.length > 0
                    ? totals.balanced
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
              {entries.length} entries across{" "}
              {new Set(entries.map((entry) => entry.transfer_id)).size} transfers
            </p>
          </div>

          <div className="ledger-controls">
            <input
              className="ledger-search"
              type="text"
              placeholder="Search by transfer ID..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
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
            <span>Displayed entries</span>
            <strong>{filteredEntries.length}</strong>
          </div>
          <div>
            <span>Transfers</span>
            <strong>{uniqueTransfers}</strong>
          </div>
          <div>
            <span>Debit entries</span>
            <strong>
              {filteredEntries.filter((entry) => entry.entry_type === "DEBIT").length}
            </strong>
          </div>
          <div>
            <span>Credit entries</span>
            <strong>
              {filteredEntries.filter((entry) => entry.entry_type === "CREDIT").length}
            </strong>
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
              ) : filteredEntries.length === 0 ? (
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
                filteredEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="ledger-sequence">
                      #{entry.entry_sequence}
                    </td>

                    <td className="ledger-id">
                      {entry.transfer_id}
                    </td>

                    <td className="ledger-id">
                      {entry.account_id}
                    </td>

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

        <div className="ledger-totals">
          <strong>Displayed totals</strong>
          <span>Debit: {formatRupees(totals.debit.toString())}</span>
          <span>Credit: {formatRupees(totals.credit.toString())}</span>
        </div>

        <div className="ledger-verification">
          <span
            className={`status-dot ${
              filteredEntries.length > 0
                ? totals.balanced
                  ? "live"
                  : "danger"
                : "neutral"
            }`}
          />
          <span>
            {loading
              ? "Calculating debit / credit verification..."
              : error
                ? "Debit / credit verification unavailable"
                : filteredEntries.length === 0
                  ? "No entries available for verification"
                  : totals.balanced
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
