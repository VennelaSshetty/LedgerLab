
import { useEffect, useState } from 'react'

type Invariant = {
  invariant: string
  name: string
  status: string
  message: string
}

type IncidentReport = {
  title: string
  scenario: string
  faultType: string
  rootCause: string
  baseline: string
  observedFault: string
  impact: string
  recovery: string
  recoveryTimeMs: number
  confirmedBy: string
  invariantSummary: {
    total: number
    passed: number
    failed: number
    notVerified: number
    overallStatus: string
  }
  invariants: Invariant[]
}

type EvidenceItem = {
  evidence_id: string
  type: string
  source: string
  timestamp: string
  data: Record<string, unknown>
}

type Evidence = {
  collected_at: string
  items: EvidenceItem[]
}

type AiAnalysis = {
  summary: string
  likelyRootCause: string
  impactAssessment: string
  recoveryAssessment: string
  claims: {
    claim: string
    evidenceIds: string[]
  }[]
  limitations: string[]
}

type ScenarioResult = {
  scenario: string
  deterministicReport: {
    runId: string
    report: IncidentReport
    evidence: Evidence
  }
  aiAnalysis: {
    runId: string
    generatedAt: string
    model: string
    accepted: boolean
    grounding: {
      accepted: boolean
      issues: string[]
    }
    analysis: AiAnalysis
  }
}

type EvaluationSummary = {
  evaluationName: string
  generatedAt: string
  executionCount: number
  scenarioCount: number
  aiAnalysisCount: number
  scenarios: ScenarioResult[]
}

const scenarioNames: Record<string, string> = {
  'database-latency': 'Database Latency',
  'database-connection-drop': 'Database Connection Drop',
  'api-crash': 'API Crash',
  'consumer-crash': 'Consumer Crash',
  'publisher-crash': 'Publisher Crash',
  'kafka-broker-outage': 'Kafka Broker Outage',
}

function formatDuration(ms?: number) {
  if (ms === undefined || ms === null) return 'Not measured'
  return `${(ms / 1000).toFixed(2)} s`
}

function formatDate(value?: string) {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

export default function IncidentReportPage() {
  const [evaluation, setEvaluation] = useState<EvaluationSummary | null>(null)
  const [selectedScenario, setSelectedScenario] = useState('')
  const [loading, setLoading] = useState(true)
  const [requestError, setRequestError] = useState('')

  useEffect(() => {
    const loadEvaluation = async () => {
      try {
        const response = await fetch('/api/incident-analysis')

        if (!response.ok) {
          throw new Error('Unable to load incident analysis evaluation.')
        }

        const data: EvaluationSummary = await response.json()

        setEvaluation(data)

        if (data.scenarios.length > 0) {
          setSelectedScenario(data.scenarios[0].scenario)
        }
      } catch (error) {
        setRequestError(
          error instanceof Error
            ? error.message
            : 'Failed to load incident analysis.',
        )
      } finally {
        setLoading(false)
      }
    }

    loadEvaluation()
  }, [])

  const selectedResult = evaluation?.scenarios.find(
    (item) => item.scenario === selectedScenario,
  )

  const report = selectedResult?.deterministicReport.report
  const ai = selectedResult?.aiAnalysis
  const evidence = selectedResult?.deterministicReport.evidence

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
          <span
            className={`status-dot ${
              loading
                ? 'neutral'
                : requestError
                  ? 'danger'
                  : 'success'
            }`}
          />
          <div>
            <strong>Report status</strong>
            <span>
              {loading
                ? 'Loading evaluation...'
                : requestError
                  ? 'Unavailable'
                  : 'Evaluation loaded'}
            </span>
          </div>
        </div>
      </section>

      {loading ? (
        <section className="incident-panel">
          <div className="incident-empty">
            <strong>Loading incident reports...</strong>
            <p>Fetching the Phase 9 evaluation snapshot.</p>
          </div>
        </section>
      ) : requestError ? (
        <section className="incident-panel">
          <div className="incident-empty">
            <strong>Unable to load incident reports</strong>
            <p>{requestError}</p>
          </div>
        </section>
      ) : evaluation && selectedResult && report && ai && evidence ? (
        <>
          <section className="incident-panel">
            <div className="incident-section-heading">
              <div>
                <h2>Select incident scenario</h2>
                <p>
                  Choose one scenario to inspect its complete incident analysis.
                </p>
              </div>
              <span className="verification-tag">
                {evaluation.scenarioCount} SCENARIOS
              </span>
            </div>

            <select
              className="incident-scenario-select"
              value={selectedScenario}
              onChange={(event) => setSelectedScenario(event.target.value)}
            >
              {evaluation.scenarios.map((item) => (
                <option key={item.scenario} value={item.scenario}>
                  {scenarioNames[item.scenario] || item.scenario}
                </option>
              ))}
            </select>

            <p className="incident-snapshot-note">
              Evaluation snapshot: {formatDate(evaluation.generatedAt)}
            </p>
          </section>

          <section className="incident-summary-grid">
            <article className="incident-card">
              <span>Incident type</span>
              <strong>{scenarioNames[report.scenario] || report.scenario}</strong>
              <p>{report.faultType}</p>
            </article>

            <article className="incident-card">
              <span>AI grounding</span>
              <strong>{ai.grounding.accepted ? 'Accepted' : 'Rejected'}</strong>
              <p>{ai.model}</p>
            </article>

            <article className="incident-card">
              <span>Recovery time</span>
              <strong>{formatDuration(report.recoveryTimeMs)}</strong>
              <p>Recorded recovery duration</p>
            </article>

            <article className="incident-card">
              <span>Invariant results</span>
              <strong>
                {report.invariantSummary.passed}/{report.invariantSummary.total}
              </strong>
              <p>{report.invariantSummary.overallStatus}</p>
            </article>
          </section>

          <section className="incident-panel">
            <div className="incident-section-heading">
              <div>
                <h2>Incident overview</h2>
                <p>{report.title}</p>
              </div>
              <span className="verification-tag">
                {report.invariantSummary.overallStatus}
              </span>
            </div>

            <div className="incident-overview-content">
              <div>
                <span>Baseline behaviour</span>
                <p>{report.baseline}</p>
              </div>
              <div>
                <span>Observed fault</span>
                <p>{report.observedFault}</p>
              </div>
              <div>
                <span>System impact</span>
                <p>{report.impact}</p>
              </div>
            </div>
          </section>

          
          <section className="incident-panel">
            <div className="incident-section-heading">
              <div>
                <h2>Invariant verification</h2>
                <p>Correctness checks performed for this scenario.</p>
              </div>
              <span className="verification-tag">I1–I6</span>
            </div>

            <div className="incident-invariants">
              {report.invariants.map((item) => (
                <div className="incident-invariant-row" key={item.invariant}>
                  <div>
                    <strong>{item.invariant} · {item.name}</strong>
                    <p>{item.message}</p>
                  </div>
                  <span
                    className={
                      item.status === 'PASS'
                        ? 'verified-status'
                        : 'unverified-status'
                    }
                  >
                    <span
                      className={`status-dot ${
                        item.status === 'PASS' ? 'success' : 'danger'
                      }`}
                    />
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </section>


          <section className="incident-detail-grid">
            <article className="incident-panel">
              <h2>Failure analysis</h2>
              <p className="transfer-subtitle">
                Root cause and observed system behaviour.
              </p>

              <div className="incident-analysis-content">
                <span>Deterministic root cause</span>
                <p>{report.rootCause}</p>
<span>AI-generated assessment</span>
<p>{ai.analysis.likelyRootCause}</p>

                <span>Impact assessment</span>
                <p>{ai.analysis.impactAssessment}</p>
              </div>
            </article>

            <article className="incident-panel">
              <h2>Recovery analysis</h2>
              <p className="transfer-subtitle">
                Recovery actions and system restoration.
              </p>

              <div className="incident-analysis-content">
                <span>Observed recovery</span>
                <p>{report.recovery}</p>
<span>AI-generated recovery assessment</span>
<p>{ai.analysis.recoveryAssessment}</p>

                <span>Confirmed by</span>
                <p>{report.confirmedBy}</p>
              </div>
            </article>
          </section>

          <section className="incident-panel">
            <div className="incident-section-heading">
              <div>
                <h2>AI incident analysis</h2>
               <p>
  AI-generated interpretation checked against the deterministic
  incident evidence. Claims are accepted only when they pass
  grounding validation.
</p>
              </div>
              <span className="verification-tag">
                {ai.accepted ? 'ACCEPTED' : 'REJECTED'}
              </span>
            </div>

            <div className="incident-analysis-content">
              <span>Grounding validation</span>
              <p>
                {ai.grounding.accepted
                  ? 'All generated claims passed grounding validation.'
                  : 'Grounding validation reported issues.'}
              </p>

              {ai.grounding.issues.length > 0 && (
                <>
                  <span>Grounding issues</span>
                  {ai.grounding.issues.map((issue, index) => (
                    <p key={index}>{issue}</p>
                  ))}
                </>
              )}

              <span>Evidence-backed claims</span>
              {ai.analysis.claims.map((claim, index) => (
                <div className="incident-claim" key={index}>
                  <p>{claim.claim}</p>
                  <small>
  Evidence:{' '}
  {claim.evidenceIds.length > 0
    ? claim.evidenceIds.map((id, index) => (
        <span key={id}>
          {index > 0 && ', '}
          <a href={`#${id}`}>{id}</a>
        </span>
      ))
    : 'None'}
</small>
                </div>
              ))}

              {ai.analysis.limitations.length > 0 && (
                <>
                  <span>Analysis limitations</span>
                  {ai.analysis.limitations.map((limitation, index) => (
                    <p key={index}>{limitation}</p>
                  ))}
                </>
              )}
            </div>
          </section>
          
<section className="incident-panel">
  <div className="incident-section-heading">
    <div>
      <h2>Evidence collected</h2>
      <p>
        Expand individual evidence items to inspect the original logs,
        metrics and timeline data.
      </p>
    </div>
    <span className="verification-tag">
      {evidence.items.length} ITEMS
    </span>
  </div>

  <div className="incident-evidence-list">
    {evidence.items.map((item) => (
      <details
        className="incident-evidence-item"
        id={item.evidence_id}
        key={item.evidence_id}
      >
        <summary className="incident-evidence-heading">
          <strong>
            {item.evidence_id} · {item.type}
          </strong>
          <span>{formatDate(item.timestamp)}</span>
        </summary>

        <p>Source: {item.source}</p>

        <pre>{JSON.stringify(item.data, null, 2)}</pre>
      </details>
    ))}
  </div>
</section>


          <section className="incident-panel">
            <div className="incident-section-heading">
              <div>
                <h2>Generated incident report</h2>
                <p>Deterministic report and matching AI evaluation.</p>
              </div>
              <span className="verification-tag">PHASE 9</span>
            </div>

            <div className="incident-analysis-content">
              <span>Report run ID</span>
              <p>{selectedResult.deterministicReport.runId}</p>

              <span>AI analysis run ID</span>
              <p>{selectedResult.aiAnalysis.runId}</p>

              <span>AI analysis generated</span>
              <p>{formatDate(selectedResult.aiAnalysis.generatedAt)}</p>

              <span>Evidence collected</span>
              <p>{formatDate(evidence.collected_at)}</p>
            </div>
          </section>
        </>
      ) : (
        <section className="incident-panel">
          <div className="incident-empty">
            <strong>No scenario reports found</strong>
            <p>The evaluation snapshot contains no scenario results.</p>
          </div>
        </section>
      )}

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Incident Report · Phase 9 evaluation</span>
      </footer>
    </>
  )
}
