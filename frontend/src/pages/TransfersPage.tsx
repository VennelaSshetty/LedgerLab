
export default function TransfersPage() {
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">MONEY MOVEMENT</div>
          <h1>Transfers</h1>
          <p className="page-description">
            Initiate and inspect reliable account-to-account transfers.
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

      <div className="transfer-layout">
        <section className="transfer-panel">
          <h2>New transfer</h2>
          <p className="transfer-subtitle">
            Transfer funds between two accounts.
          </p>

          <form className="transfer-form">
            <label htmlFor="from-account">From</label>
            <select id="from-account" defaultValue="" disabled>
              <option value="">Account list integration pending</option>
            </select>

            <label htmlFor="to-account">To</label>
            <select id="to-account" defaultValue="" disabled>
              <option value="">Account list integration pending</option>
            </select>

            <label htmlFor="transfer-amount">Amount (₹)</label>
            <input
              id="transfer-amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              disabled
            />

            <label htmlFor="idempotency-key">Idempotency key</label>
            <input
              id="idempotency-key"
              type="text"
              placeholder="Generated when API integration is added"
              disabled
            />

            <div className="transfer-actions">
              <button type="button" className="primary-button" disabled>
                Send transfer
              </button>
              <button type="button" className="secondary-button" disabled>
                Retry same request
              </button>
            </div>
          </form>

          <div className="transfer-note">
            Transfer form integration is pending.
          </div>
        </section>

        <section className="transfer-panel response-panel">
          <h2>Server response</h2>
          <p className="transfer-subtitle">
            Actual response from the transfer API.
          </p>

          <div className="response-empty">
            <span className="status-dot neutral" />
            <strong>No transfer submitted</strong>
            <p>
              HTTP status, transfer details and server errors will
              appear here when API integration is complete.
            </p>
          </div>
        </section>
      </div>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Transfers · API integration pending</span>
      </footer>
    </>
  )
}
