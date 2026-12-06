
import { useEffect, useState } from 'react'

const scenarios = [
  {
    id: 'database-latency',
    name: 'Database Latency',
    description: 'Introduce database response delays.',
    target: 'PostgreSQL',
    testFile: 'failure-lab.database-latency.test.ts',
    fault: '200 ms database latency',
  },
  {
    id: 'database-connection-drop',
    name: 'Database Connection Drop',
    description: 'Simulate interrupted database connections.',
    target: 'PostgreSQL',
    testFile: 'failure-lab.database-connection-drop.test.ts',
    fault: 'Database connection reset',
  },
  {
    id: 'api-crash',
    name: 'API Crash',
    description: 'Crash the API before transaction commit.',
    target: 'API server',
    testFile: 'failure-lab.api-crash.test.ts',
    fault: 'API process termination before COMMIT',
  },
  {
    id: 'consumer-crash',
    name: 'Consumer Crash',
    description: 'Interrupt Kafka consumer processing.',
    target: 'Kafka consumer',
    testFile: 'failure-lab.consumer-crash.test.ts',
    fault: 'Consumer termination after database commit',
  },
  {
    id: 'publisher-crash',
    name: 'Publisher Crash',
    description: 'Interrupt outbox event publishing.',
    target: 'Outbox publisher',
    testFile: 'failure-lab.publisher-crash.test.ts',
    fault: 'Publisher termination before outbox acknowledgement',
  },
  {
    id: 'kafka-broker-outage',
    name: 'Kafka Broker Outage',
    description: 'Simulate unavailable message infrastructure.',
    target: 'Kafka',
    testFile: 'failure-lab.kafka-broker-outage.test.ts',
    fault: 'Kafka broker unavailable',
  },
] as const

type Scenario = (typeof scenarios)[number]

type ExperimentRun = {
  id: string
  scenarioId: string
  status: 'RUNNING' | 'PASSED' | 'FAILED'
  startedAt: string
  completedAt?: string
  durationMs?: number
  output: string
  reportUrl?: string
  error?: string
}

function cleanOutput(output: string) {
  return output.replace(/\u001b\[[0-9;]*m/g, '')
}

function extractInvariants(output: string) {
  return cleanOutput(output)
    .split('\n')
    .map((line) => {
      const match = line.match(
        /^\[(PASS|FAIL)\]\s+(I\d+)\s+-\s+([^:]+):?\s*(.*)$/,
      )

      if (!match) return null

      return {
        status: match[1],
        id: match[2],
        name: match[3].trim(),
        result: match[4].trim(),
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
}

function formatDuration(ms?: number) {
  if (ms === undefined) return '—'
  return `${(ms / 1000).toFixed(2)} s`
}

function formatTime(value?: string) {
  if (!value) return '—'
  return new Date(value).toLocaleTimeString()
}

export default function FailureLabPage() {
  const [selectedScenario, setSelectedScenario] = useState<Scenario | null>(null)
  const [run, setRun] = useState<ExperimentRun | null>(null)
  const [starting, setStarting] = useState(false)
  const [requestError, setRequestError] = useState('')

  const isRunning = run?.status === 'RUNNING'

  // Poll the existing backend runner while the experiment is running.
  useEffect(() => {
    if (!run?.id || run.status !== 'RUNNING') return

    const poll = async () => {
      try {
        const response = await fetch(`/api/failure-lab/runs/${run.id}`)

        if (!response.ok) {
          throw new Error('Unable to fetch experiment status.')
        }

        const updatedRun: ExperimentRun = await response.json()
        setRun(updatedRun)
      } catch (error) {
        setRequestError(
          error instanceof Error ? error.message : 'Status polling failed.',
        )
      }
    }

    const interval = window.setInterval(poll, 1500)

    return () => window.clearInterval(interval)
  }, [run?.id, run?.status])

  const configureScenario = (scenario: Scenario) => {
    setSelectedScenario(scenario)
    setRun(null)
    setRequestError('')
  }

  const backToScenarios = () => {
    if (isRunning || starting) return

    setSelectedScenario(null)
    setRun(null)
    setRequestError('')
  }

  const startExperiment = async () => {
    if (!selectedScenario || starting || isRunning) return

    setStarting(true)
    setRequestError('')
    setRun(null)

    try {
      const response = await fetch(
        `/api/failure-lab/run/${selectedScenario.id}`,
        { method: 'POST' },
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          data.error || data.message || 'Unable to start experiment.',
        )
      }

      setRun(data)
    } catch (error) {
      setRequestError(
        error instanceof Error
          ? error.message
          : 'Experiment could not start.',
      )
    } finally {
      setStarting(false)
    }
  }

  const invariants = run ? extractInvariants(run.output) : []
  const output = run ? cleanOutput(run.output) : ''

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
          <span
            className={`status-dot ${
              isRunning
                ? 'neutral'
                : run?.status === 'PASSED'
                  ? 'success'
                  : run?.status === 'FAILED'
                    ? 'danger'
                    : 'neutral'
            }`}
          />
          <div>
            <strong>Experiment status</strong>
            <span>{run?.status || 'Ready'}</span>
          </div>
        </div>
      </section>

      {!selectedScenario ? (
        // SCREEN 1: Choose one of the six experiments.
        <section className="section">
          <div className="section-heading">
            <div>
              <h2>Fault scenarios</h2>
              <p>Select an experiment to view its details and execute it.</p>
            </div>
            <span className="verification-tag">6 EXPERIMENTS</span>
          </div>

          <div className="failure-scenario-grid">
            {scenarios.map((scenario) => (
              <article
                className="failure-scenario-card"
                key={scenario.id}
              >
                <div className="failure-scenario-top">
                  <span className="failure-scenario-icon">⚡</span>
                  <span className="scenario-status">Ready to configure</span>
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
                  onClick={() => configureScenario(scenario)}
                >
                  Configure experiment
                </button>
              </article>
            ))}
          </div>
        </section>
      ) : (
        // SCREEN 2: Selected experiment, execution and results.
        <>
          <section className="section">
            <button
              type="button"
              className="secondary-button failure-back-button"
              disabled={isRunning || starting}
              onClick={backToScenarios}
            >
              ← Back to scenarios
            </button>

            <div className="failure-detail-heading">
              <div>
                <div className="eyebrow">SELECTED EXPERIMENT</div>
                <h2>{selectedScenario.name}</h2>
                <p className="page-description">
                  {selectedScenario.description}
                </p>
              </div>

              <span className="verification-tag">
                {isRunning ? 'RUNNING' : run?.status || 'READY'}
              </span>
            </div>
          </section>

          <section className="transfer-panel failure-details-panel">
            <h2>Experiment details</h2>
            <p className="transfer-subtitle">
              Predefined configuration from the existing integration test.
            </p>

            <div className="failure-details-grid">
              <div className="failure-detail-item">
                <span>SELECTED SCENARIO</span>
                <strong>{selectedScenario.name}</strong>
              </div>

              <div className="failure-detail-item">
                <span>FAULT TARGET</span>
                <strong>{selectedScenario.target}</strong>
              </div>

              <div className="failure-detail-item">
                <span>FAULT CONFIGURATION</span>
                <strong>{selectedScenario.fault}</strong>
              </div>

              <div className="failure-detail-item">
                <span>INTEGRATION TEST</span>
                <strong className="failure-test-file">
                  {selectedScenario.testFile}
                </strong>
              </div>
            </div>

            <div className="failure-start-area">
              <button
                type="button"
                className="primary-button"
                disabled={starting || isRunning}
                onClick={startExperiment}
              >
                {starting
                  ? 'Starting experiment...'
                  : isRunning
                    ? 'Experiment running...'
                    : run
                      ? 'Run experiment again'
                      : 'Start experiment'}
              </button>

              <p className="transfer-note">
                This experiment uses the existing backend integration test
                and its predefined fault configuration.
              </p>

              {requestError && (
                <p className="form-error">{requestError}</p>
              )}
            </div>
          </section>

          {run && (
            <>
              <section className="transfer-panel failure-results-panel">
                <h2>Experiment results</h2>
                <p className="transfer-subtitle">
                  Actual execution status and observed system behaviour.
                </p>

                <div className="failure-details-grid">
                  <div className="failure-detail-item">
                    <span>EXECUTION STATUS</span>
                    <strong>{run.status}</strong>
                  </div>

                  <div className="failure-detail-item">
                    <span>RUN ID</span>
                    <strong className="failure-test-file">{run.id}</strong>
                  </div>

                  <div className="failure-detail-item">
                    <span>EXECUTION DURATION</span>
                    <strong>{formatDuration(run.durationMs)}</strong>
                  </div>

                  <div className="failure-detail-item">
                    <span>INVARIANT VERIFICATION</span>
                    <strong>
                      {invariants.length
                        ? `${invariants.filter((item) => item.status === 'PASS').length}/${invariants.length} passed`
                        : run.status === 'RUNNING'
                          ? 'Waiting for verification...'
                          : 'No invariant results found'}
                    </strong>
                  </div>
                </div>

                {invariants.length > 0 && (
                  <div className="failure-invariant-list">
                    <h3>Invariant checks</h3>

                    {invariants.map((item) => (
                      <div
                        key={item.id}
                        className="failure-invariant-result"
                      >
                        <div>
                          <strong>
                            {item.id} · {item.name}
                          </strong>
                          <span
                            className={
                              item.status === 'PASS'
                                ? 'failure-pass'
                                : 'failure-fail'
                            }
                          >
                            {item.status}
                          </span>
                        </div>
                        <p>{item.result}</p>
                      </div>
                    ))}
                  </div>
                )}

                {run.error && (
                  <p className="form-error">{run.error}</p>
                )}

                {run.reportUrl && run.status !== 'RUNNING' && (
                  <a
                    className="secondary-button failure-report-link"
                    href={run.reportUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View HTML failure report ↗
                  </a>
                )}

                <div className="failure-output-section">
                  <h3>Execution output</h3>
                  <pre className="failure-output">
                    {output || 'Waiting for test output...'}
                  </pre>
                </div>
              </section>

              <section className="section">
                <div className="section-heading">
                  <div>
                    <h2>Recovery timeline</h2>
                    <p>
                      Experiment execution lifecycle and system restoration.
                    </p>
                  </div>
                  <span className="verification-tag">RECOVERY</span>
                </div>

                <div className="invariant-panel failure-timeline">
                  <div className="failure-timeline-events">
                    <div className="failure-timeline-event">
                      <span className="status-dot success" />
                      <div>
                        <strong>Experiment started</strong>
                        <p>{formatTime(run.startedAt)}</p>
                      </div>
                    </div>

                    {isRunning && (
                      <div className="failure-timeline-event">
                        <span className="status-dot neutral" />
                        <div>
                          <strong>Experiment currently running</strong>
                          <p>Waiting for the backend test to finish.</p>
                        </div>
                      </div>
                    )}

                    {run.completedAt && (
                      <div className="failure-timeline-event">
                        <span
                          className={`status-dot ${
                            run.status === 'PASSED' ? 'success' : 'danger'
                          }`}
                        />
                        <div>
                          <strong>
                            Experiment completed — {run.status}
                          </strong>
                          <p>{formatTime(run.completedAt)}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Failure Lab · Experiment execution</span>
      </footer>
    </>
  )
}
