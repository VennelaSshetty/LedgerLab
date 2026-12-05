export default function LedgerExplorerPage() {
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
          <span className="status-dot neutral" />
          <div>
            <strong>Books balance</strong>
            <span>Verification not connected</span>
          </div>
        </div>
      </section>

      <section className="ledger-panel">
        <div className="ledger-toolbar">
          <div>
            <h2>Transfer ledger entries</h2>
            <p className="transfer-subtitle">
              Search and inspect the double-entry record for a transfer.
            </p>
          </div>

          <input
            className="ledger-search"
            type="text"
            placeholder="Search by transfer ID..."
            disabled
          />
        </div>

        <div className="ledger-table-wrapper">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Entry</th>
                <th>Account</th>
                <th>Debit</th>
                <th>Credit</th>
              </tr>
            </thead>

            <tbody>
              <tr>
                <td colSpan={4} className="ledger-empty">
                  <span className="status-dot neutral" />
                  <strong>No ledger entries to display</strong>
                  <p>
                    Ledger entries will appear here when a transfer is
                    selected and the ledger API is connected.
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="ledger-totals">
          <strong>Totals</strong>
          <span>Debit —</span>
          <span>Credit —</span>
        </div>

        <div className="ledger-verification">
          <span className="status-dot neutral" />
          <span>Debit / credit verification not connected</span>
        </div>

        <div className="ledger-journey">
          <span>TRANSFER JOURNEY</span>
          <p>API <span>→</span> Outbox <span>→</span> Kafka <span>→</span> Consumer <span>→</span> Projection</p>
        </div>
      </section>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Ledger Explorer · API integration pending</span>
      </footer>
    </>
  )
}