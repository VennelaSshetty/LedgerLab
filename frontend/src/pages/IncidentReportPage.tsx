export default function IncidentReportPage() {
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">INCIDENT ANALYSIS</div>
          <h1>Incident Report</h1>
          <p className="page-description">
            Understand failures, recovery behaviour, and their impact on ledger integrity.
          </p>
        </div>

        <div className="balance-status">
          <span className="status-dot neutral" />
          <div>
            <strong>Report status</strong>
            <span>No incident report generated</span>
          </div>
        </div>
      </section>

      <section className="incident-summary-grid">
        <article className="incident-card">
          <span>Incident type</span>
          <strong>—</strong>
          <p>Detected failure scenario</p>
        </article>

        <article className="incident-card">
          <span>Severity</span>
          <strong>—</strong>
          <p>Assessed incident impact</p>
        </article>

        <article className="incident-card">
          <span>Recovery time</span>
          <strong>—</strong>
          <p>Time to system recovery</p>
        </article>

        <article className="incident-card">
          <span>Invariant results</span>
          <strong>—</strong>
          <p>Verification after recovery</p>
        </article>
      </section>

      <section className="incident-panel">
        <div className="incident-section-heading">
          <div>
            <h2>Incident overview</h2>
            <p>Summary of the detected failure and its impact.</p>
          </div>
          <span className="verification-tag">NOT GENERATED</span>
        </div>

        <div className="incident-empty">
          <span className="status-dot neutral" />
          <strong>No incident data available</strong>
          <p>
            An incident summary will appear here after a Failure Lab
            experiment has been analysed.
          </p>
        </div>
      </section>

      <section className="incident-detail-grid">
        <article className="incident-panel">
          <h2>Failure analysis</h2>
          <p className="transfer-subtitle">
            Root cause and observed system behaviour.
          </p>
          <div className="incident-detail-empty">
            Failure analysis is not available yet.
          </div>
        </article>

        <article className="incident-panel">
          <h2>Recovery analysis</h2>
          <p className="transfer-subtitle">
            Recovery actions and system restoration.
          </p>
          <div className="incident-detail-empty">
            Recovery details are not available yet.
          </div>
        </article>
      </section>

      <section className="incident-panel">
        <div className="incident-section-heading">
          <div>
            <h2>Invariant verification</h2>
            <p>Correctness checks performed after recovery.</p>
          </div>
          <span className="verification-tag">I1–I6</span>
        </div>

        <div className="incident-invariants">
          {['I1 · Conservation of money', 'I2 · Debit = Credit',
            'I3 · No negative balances', 'I4 · Exactly-once effect',
            'I5 · Atomic transfers', 'I6 · Projection consistency'].map((item) => (
            <div className="incident-invariant-row" key={item}>
              <span>{item}</span>
              <span className="unverified-status">
                <span className="status-dot neutral" />
                Not verified
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="incident-panel">
        <div className="incident-section-heading">
          <div>
            <h2>Generated incident report</h2>
            <p>Structured report produced from the experiment results.</p>
          </div>
        </div>

        <div className="incident-report-empty">
          <strong>No report generated</strong>
          <p>
            The structured incident report will appear here after
            the incident generator receives experiment results.
          </p>
        </div>
      </section>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Incident Report · API integration pending</span>
      </footer>
    </>
  )
}