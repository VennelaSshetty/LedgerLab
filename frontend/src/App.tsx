import { useEffect, useState } from 'react'
import './App.css'
import TransfersPage from './pages/TransfersPage'
import LedgerExplorerPage from './pages/LedgerExplorerPage'
import ReconciliationPage from './pages/ReconciliationPage'
import FailureLabPage from './pages/FailureLabPage'
import IncidentReportPage from './pages/IncidentReportPage'

interface OverviewData {
  transfersPerSecond: number | null
  p99LatencyMs: number | null
  outboxBacklog: number | null
  consumerLag: number | null
  observedAt: string
}

const invariants = [
  { id: 'I1', name: 'Conservation of money', detail: 'Total money must never change.' },
  { id: 'I2', name: 'Debit = Credit', detail: 'Every transfer must balance.' },
  { id: 'I3', name: 'No negative balances', detail: 'Accounts cannot go below zero.' },
  { id: 'I4', name: 'Exactly-once effect', detail: 'Acknowledged transfers must exist exactly once.' },
  { id: 'I5', name: 'Atomic transfers', detail: 'No partial transfers are allowed.' },
  { id: 'I6', name: 'Projection consistency', detail: 'Projections must match the ledger after recovery.' },
]

function formatMetric(value: number | null | undefined, decimals = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }

  return value.toLocaleString('en-US', {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  })
}

function App() {
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
const [activePage, setActivePage] = useState<
  | 'overview'
  | 'transfers'
  | 'ledger'
  | 'reconciliation'
  | 'failure'
  | 'incident'
>('overview')

  useEffect(() => {
    let active = true

    async function loadOverview() {
      try {
        const response = await fetch('/api/dashboard/overview')

        if (!response.ok) {
          throw new Error(`Dashboard API returned ${response.status}`)
        }

        const data: OverviewData = await response.json()

        if (active) {
          setOverview(data)
          setError(null)
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load dashboard')
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadOverview()
    const interval = window.setInterval(loadOverview, 5000)

    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [])

  const metrics = [
    {
      label: 'Transfers / sec',
      value: formatMetric(overview?.transfersPerSecond, 2),
      unit: 'TPS',
      description: 'New transfers · rolling 60 seconds',
      icon: '↗',
    },
    {
      label: 'p99 latency',
      value: formatMetric(overview?.p99LatencyMs, 2),
      unit: 'ms',
      description: 'Recent HTTP request samples',
      icon: '◷',
    },
    {
      label: 'Outbox backlog',
      value: formatMetric(overview?.outboxBacklog),
      unit: 'events',
      description: 'Pending + processing events',
      icon: '▤',
    },
    {
      label: 'Consumer lag',
      value: formatMetric(overview?.consumerLag),
      unit: 'messages',
      description: 'Unconsumed Kafka messages',
      icon: '⇄',
    },
  ]

  const updatedAt = overview?.observedAt
    ? new Date(overview.observedAt).toLocaleTimeString()
    : 'Waiting for data'

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">L</div>
          <div>
            <span className="brand-name">LedgerLab</span>
            <span className="brand-caption">RELIABLE SYSTEMS</span>
          </div>
        </div>

        <div className="sidebar-label">WORKSPACE</div>

        <nav className="navigation">
  <button
    className={`nav-item ${activePage === 'overview' ? 'active' : ''}`}
    onClick={() => setActivePage('overview')}
  >
    <span className="nav-icon">▦</span>
    Overview
    {activePage === 'overview' && <span className="nav-indicator" />}
  </button>

  <button
    className={`nav-item ${activePage === 'transfers' ? 'active' : ''}`}
    onClick={() => setActivePage('transfers')}
  >
    <span className="nav-icon">⇄</span>
    Transfers
    {activePage === 'transfers' && <span className="nav-indicator" />}
  </button>

  <button
  className={`nav-item ${activePage === 'ledger' ? 'active' : ''}`}
  onClick={() => setActivePage('ledger')}
>
  <span className="nav-icon">▤</span>
  Ledger Explorer
  {activePage === 'ledger' && <span className="nav-indicator" />}
</button>

  <button
  className={`nav-item ${activePage === 'reconciliation' ? 'active' : ''}`}
  onClick={() => setActivePage('reconciliation')}
>
  <span className="nav-icon">◈</span>
  Reconciliation
  {activePage === 'reconciliation' && <span className="nav-indicator" />}
</button>

  <button
  className={`nav-item ${activePage === 'failure' ? 'active' : ''}`}
  onClick={() => setActivePage('failure')}
>
  <span className="nav-icon">⚡</span>
  Failure Lab
  {activePage === 'failure' && <span className="nav-indicator" />}
</button>

  <button
  className={`nav-item ${activePage === 'incident' ? 'active' : ''}`}
  onClick={() => setActivePage('incident')}
>
  <span className="nav-icon">▧</span>
  Incident Report
  {activePage === 'incident' && <span className="nav-indicator" />}
</button>

</nav>

        <div className="sidebar-bottom">
          <div className="system-indicator">
            <span className="system-dot" />
            <div>
              <strong>Backend connection</strong>
              <span>{error ? 'Connection issue' : loading ? 'Connecting…' : 'API reachable'}</span>
            </div>
          </div>
          <span className="version-label">PHASE 10 · FRONTEND</span>
        </div>
      </aside>

      <section className="main-content" id="overview">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
          <strong>
  {activePage === 'overview'
    ? 'Overview'
    : activePage === 'transfers'
      ? 'Transfers'
      : activePage === 'ledger'
        ? 'Ledger Explorer'
        : activePage === 'reconciliation'
          ? 'Reconciliation'
          : activePage === 'failure'
            ? 'Failure Lab'
            : 'Incident Report'}
</strong>
          </div>
          <div className="topbar-right">
            <span className="environment-tag">LOCAL ENVIRONMENT</span>
            <div className="avatar">LL</div>
          </div>
        </header>

        <div className="dashboard" hidden={activePage !== 'overview'}>
          <section className="page-heading">
            <div>
              <div className="eyebrow">SYSTEM OVERVIEW</div>
              <h1>Overview</h1>
              <p className="page-description">
                Monitor ledger health, transfer performance, and system reliability.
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

          {error && (
            <div className="error-banner">
              <span>!</span>
              <div>
                <strong>Unable to refresh dashboard metrics</strong>
                <p>{error}. Check that the backend is running.</p>
              </div>
            </div>
          )}

          <section className="section">
            <div className="section-heading">
              <div>
                <h2>Performance metrics</h2>
                <p>Live measurements from the backend</p>
              </div>
              <div className="refresh-indicator">
                <span className={error ? 'status-dot danger' : 'status-dot live'} />
                {loading ? 'Loading metrics' : error ? 'Refresh failed' : 'Auto-refresh · 5s'}
              </div>
            </div>

            <div className="metric-grid">
              {metrics.map((metric, index) => (
                <article className="metric-card" key={metric.label}>
                  <div className="metric-top">
                    <span className="metric-label">{metric.label}</span>
                    <span className={`metric-icon metric-icon-${index}`}>{metric.icon}</span>
                  </div>
                  <div className="metric-value-row">
                    <span className="metric-value">{metric.value}</span>
                    <span className="metric-unit">{metric.unit}</span>
                  </div>
                  <p className="metric-description">{metric.description}</p>
                </article>
              ))}
            </div>

            <div className="data-footnote">
              <span className="status-dot live" />
              Last snapshot: {updatedAt}
              <span className="footnote-divider">·</span>
              Values are supplied by the backend
            </div>
          </section>

          <section className="section">
            <div className="section-heading">
              <div>
                <h2>Ledger invariants</h2>
                <p>Core correctness guarantees monitored by LedgerLab</p>
              </div>
              <span className="verification-tag">6 INVARIANTS</span>
            </div>

            <div className="invariant-panel">
              <div className="invariant-table-header">
                <span>INVARIANT</span>
                <span>GUARANTEE</span>
                <span>STATUS</span>
              </div>

              {invariants.map((item) => (
                <div className="invariant-row" key={item.id}>
                  <span className="invariant-id">{item.id}</span>
                  <div className="invariant-name">
                    <strong>{item.name}</strong>
                    <span>{item.detail}</span>
                  </div>
                  <span className="unverified-status">
                    <span className="status-dot neutral" />
                    Not verified
                  </span>
                </div>
              ))}
              <div className="invariant-footer">
                Invariant verification results are not yet connected to the dashboard API.
              </div>
            </div>
          </section>

          <section className="section comparison-section">
            <div className="section-heading">
              <div>
                <h2>Naive vs. Correct</h2>
                <p>Compare unsafe transfer handling with the reliable ledger implementation</p>
              </div>
              <span className="verification-tag">BENCHMARK</span>
            </div>

            <div className="comparison-grid">
              <article className="comparison-card naive-card">
                <div className="comparison-title">
                  <span className="comparison-symbol">×</span>
                  <div>
                    <h3>Naive implementation</h3>
                    <span>Unsafe transfer path</span>
                  </div>
                </div>
                <div className="comparison-empty">
                  <strong>—</strong>
                  <span>Benchmark data not connected</span>
                </div>
              </article>

              <article className="comparison-card correct-card">
                <div className="comparison-title">
                  <span className="comparison-symbol">✓</span>
                  <div>
                    <h3>Correct implementation</h3>
                    <span>Transactional ledger path</span>
                  </div>
                </div>
                <div className="comparison-empty">
                  <strong>—</strong>
                  <span>Benchmark data not connected</span>
                </div>
              </article>
            </div>
          </section>

                   <footer className="dashboard-footer">
            <span>LedgerLab · Reliable money movement</span>
            <span>Overview · Last updated {updatedAt}</span>
          </footer>
        </div>

        <div className="dashboard" hidden={activePage !== 'transfers'}>
          <TransfersPage />
        </div>

        <div className="dashboard" hidden={activePage !== 'ledger'}>
  <LedgerExplorerPage />
</div>

        <div className="dashboard" hidden={activePage !== 'reconciliation'}>
  <ReconciliationPage />
</div>

   <div className="dashboard" hidden={activePage !== 'failure'}>
  <FailureLabPage />
</div>

<div className="dashboard" hidden={activePage !== 'incident'}>
  <IncidentReportPage />
</div>

      </section>
    </main>
  )
}

export default App