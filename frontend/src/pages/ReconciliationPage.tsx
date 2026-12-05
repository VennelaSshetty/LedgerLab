
export default function ReconciliationPage() {
  const issueTypes = [
    'Missing projections',
    'Cached balance mismatch',
    'Projection mismatch',
    'Projection lag',
    'Invalid ledger entries',
  ]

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
          <span className="status-dot neutral" />
          <div>
            <strong>Reconciliation status</strong>
            <span>Verification not connected</span>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Reconciliation summary</h2>
            <p>Results from the latest reconciliation run</p>
          </div>
          <button className="primary-button" type="button" disabled>
            Run reconciliation
          </button>
        </div>

        <div className="reconciliation-metrics">
          <article className="metric-card">
            <span className="metric-label">Accounts checked</span>
            <div className="metric-value-row">
              <span className="metric-value">—</span>
            </div>
            <p className="metric-description">Total accounts inspected</p>
          </article>

          <article className="metric-card">
            <span className="metric-label">Consistent accounts</span>
            <div className="metric-value-row">
              <span className="metric-value">—</span>
            </div>
            <p className="metric-description">Accounts passing verification</p>
          </article>

          <article className="metric-card">
            <span className="metric-label">Issues detected</span>
            <div className="metric-value-row">
              <span className="metric-value">—</span>
            </div>
            <p className="metric-description">Discrepancies requiring inspection</p>
          </article>

          <article className="metric-card">
            <span className="metric-label">Last reconciliation</span>
            <div className="metric-value-row">
              <span className="metric-value">—</span>
            </div>
            <p className="metric-description">No run connected</p>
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
            <div className="reconciliation-issue" key={issue}>
              <span>{issue}</span>
              <strong>—</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Reconciliation issues</h2>
            <p>Inspect account-level discrepancies</p>
          </div>
          <span className="verification-tag">ISSUE LOG</span>
        </div>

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
                <tr>
                  <td colSpan={5} className="reconciliation-empty">
                    <span className="status-dot neutral" />
                    <strong>No reconciliation results available</strong>
                    <p>
                      Account discrepancies will appear here when
                      reconciliation API integration is complete.
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Reconciliation · API integration pending</span>
      </footer>
    </>
  )
}
