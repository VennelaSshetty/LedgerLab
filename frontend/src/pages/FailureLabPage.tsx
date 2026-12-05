
export default function FailureLabPage() {
  const scenarios = [
    {
      id: 'database-latency',
      name: 'Database latency',
      description: 'Introduce database response delays.',
      target: 'PostgreSQL',
      icon: '◷',
    },
    {
      id: 'database-reset',
      name: 'Database connection reset',
      description: 'Simulate interrupted database connections.',
      target: 'PostgreSQL',
      icon: '⌁',
    },
    {
      id: 'publisher-crash',
      name: 'Publisher crash',
      description: 'Simulate an outbox publisher interruption.',
      target: 'Outbox publisher',
      icon: '⚡',
    },
    {
      id: 'kafka-outage',
      name: 'Kafka outage',
      description: 'Simulate unavailable message infrastructure.',
      target: 'Kafka',
      icon: '⇄',
    },
  ]

  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">CHAOS ENGINEERING</div>
          <h1>Failure Lab</h1>
          <p className="page-description">
            Inject controlled failures and inspect how the ledger system recovers.
          </p>
        </div>

        <div className="balance-status">
          <span className="status-dot neutral" />
          <div>
            <strong>Experiment status</strong>
            <span>No experiment running</span>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Fault scenarios</h2>
            <p>Select a failure scenario to investigate system resilience.</p>
          </div>
          <span className="verification-tag">FAILURE INJECTION</span>
        </div>

        <div className="failure-scenario-grid">
          {scenarios.map((scenario) => (
            <article className="failure-scenario-card" key={scenario.id}>
              <div className="failure-scenario-top">
                <span className="failure-scenario-icon">{scenario.icon}</span>
                <span className="scenario-status">
                  Not configured
                </span>
              </div>

              <h3>{scenario.name}</h3>
              <p>{scenario.description}</p>

              <div className="scenario-target">
                <span>FAULT TARGET</span>
                <strong>{scenario.target}</strong>
              </div>

              <button
                type="button"
                className="secondary-button"
                disabled
              >
                Configure experiment
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="failure-workspace">
        <section className="transfer-panel">
          <h2>Experiment configuration</h2>
          <p className="transfer-subtitle">
            Configure the fault parameters before starting an experiment.
          </p>

          <form className="failure-form">
            <label htmlFor="failure-scenario">Selected scenario</label>
            <select id="failure-scenario" defaultValue="" disabled>
              <option value="">Select a fault scenario</option>
            </select>

            <label htmlFor="failure-duration">Fault duration</label>
            <input
              id="failure-duration"
              type="number"
              placeholder="Duration in seconds"
              disabled
            />

            <label htmlFor="failure-intensity">Fault intensity</label>
            <select id="failure-intensity" defaultValue="" disabled>
              <option value="">Select intensity</option>
            </select>

            <button
              type="button"
              className="primary-button"
              disabled
            >
              Start experiment
            </button>
          </form>

          <div className="transfer-note">
            Experiment controls will be enabled after Failure Lab API integration.
          </div>
        </section>

        <section className="transfer-panel">
          <h2>Experiment results</h2>
          <p className="transfer-subtitle">
            Execution status and observed system behaviour.
          </p>

          <div className="failure-empty">
            <span className="status-dot neutral" />
            <strong>No experiment results available</strong>
            <p>
              Fault injection results, recovery status and invariant
              verification will appear here after an experiment runs.
            </p>
          </div>
        </section>
      </section>

      <section className="section">
        <div className="section-heading">
          <div>
            <h2>Recovery timeline</h2>
            <p>Track failure detection, recovery and system restoration.</p>
          </div>
          <span className="verification-tag">RECOVERY</span>
        </div>

        <div className="invariant-panel failure-timeline">
          <div className="failure-timeline-empty">
            <span className="status-dot neutral" />
            <strong>No recovery events recorded</strong>
            <p>
              Recovery events will appear here when an experiment is executed.
            </p>
          </div>
        </div>
      </section>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Failure Lab · API integration pending</span>
      </footer>
    </>
  )
}
