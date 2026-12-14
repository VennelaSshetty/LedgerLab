# LedgerLab
 
> A fault-tested double-entry ledger built to answer one question: **when concurrency, retries, crashes and infrastructure outages happen, can the system recover without creating, losing or duplicating money?**
 
[![CI](https://github.com/VennelaSshetty/LedgerLab/actions/workflows/ci.yml/badge.svg)](https://github.com/VennelaSshetty/LedgerLab/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-TypeScript-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Apache Kafka](https://img.shields.io/badge/Apache%20Kafka-4.4.0-231F20?logo=apachekafka&logoColor=white)](https://kafka.apache.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Prometheus](https://img.shields.io/badge/Prometheus-Monitoring-E6522C?logo=prometheus&logoColor=white)](https://prometheus.io/)
[![Grafana](https://img.shields.io/badge/Grafana-Dashboards-F46800?logo=grafana&logoColor=white)](https://grafana.com/)
 
![LedgerLab overview](./docs/images/frontend-overview.jpg)
 
LedgerLab moves money with PostgreSQL transactions, a transactional outbox and Kafka. An independent verifier checks six financial invariants using database state and recorded execution history. A built-in Failure Lab attacks the system (database latency, dropped connections, crashed processes, a real Kafka outage) and re-checks every invariant after recovery.
 
**Latest CI run: 430 test cases passing** (423 unit and integration tests across 56 files, plus 7 Failure Lab scenarios, with both Docker images building).
 
---
 
## Table of Contents
 
- [Quick Start](#quick-start)
  - [Create Demo Users and Accounts](#create-demo-users-and-accounts)
- [Overview](#overview)
- [Engineering Highlights](#engineering-highlights)
- [Architecture](#architecture)
- [Financial Correctness Model](#financial-correctness-model)
- [Concurrency and Idempotency](#concurrency-and-idempotency)
- [Transactional Outbox and Kafka](#transactional-outbox-and-kafka)
- [Testing and Workload Engineering](#testing-and-workload-engineering)
- [Failure Lab](#failure-lab)
- [Naive Mode vs Safe Mode](#naive-mode-vs-safe-mode)
- [Observability and Anomaly Detection](#observability-and-anomaly-detection)
- [AI-Assisted Incident Analysis](#ai-assisted-incident-analysis)
- [Frontend](#frontend)
- [Algorithms Implemented](#algorithms-implemented)
- [Technology Stack](#technology-stack)
- [Verification and CI](#verification-and-ci)
- [Project Structure](#project-structure)
- [Engineering Documentation](#engineering-documentation)
- [Troubleshooting](#troubleshooting)
- [Scope and Limitations](#scope-and-limitations)
 
---
 
## Quick Start
 
One command starts everything. You do not need to install Node.js, PostgreSQL or Kafka.
 
**Prerequisites:** Git and Docker Desktop (or Docker Engine with Compose).
 
```bash
# 1. Clone
git clone https://github.com/VennelaSshetty/LedgerLab.git
cd LedgerLab
 
# 2. Create local config from the committed templates
cp backend/.env.example backend/.env
cp infra/.env.example infra/.env
```
 
On Windows PowerShell:
 
```powershell
Copy-Item .\backend\.env.example .\backend\.env
Copy-Item .\infra\.env.example .\infra\.env
```
 
```bash
# 3. Build and start the complete stack
docker compose up -d --build
 
# 4. Check status
docker compose ps
```
 
The initialization and migration jobs exit after finishing their work, which is expected. The long-running services (API, publisher, consumer, frontend, PostgreSQL, Kafka, Toxiproxy, Prometheus, Grafana) should stay running.
 
![docker compose ps](./docs/images/docker-compose-ps.jpg)
 
| Component | URL |
|---|---|
| **React frontend** | http://localhost:8080 |
| Backend API | http://localhost:3000 |
| Grafana | http://localhost:3001 |
| Prometheus | http://localhost:9090 |
| Toxiproxy API | http://localhost:8474 |
| PostgreSQL | `127.0.0.1:5433` |
| Kafka | `127.0.0.1:9092` |

### Create Demo Users and Accounts

The frontend does not currently support user or account creation. The following script is for **Windows PowerShell**.

The Transfers page needs existing account IDs to send transfers. Run this script to create demo users in PostgreSQL, create their accounts through the API, and print the generated account IDs to paste into the Transfers form.

The names, emails and opening balances below are examples. If you replace them, update the corresponding values in both the PowerShell array and SQL statement.

```powershell
$users = @(
    @{ Name = "Aarav Sharma";  Email = "aarav@ledgerlab.test";  Balance = "1000000" },
    @{ Name = "Diya Rao";      Email = "diya@ledgerlab.test";   Balance = "1500000" },
    @{ Name = "Ishaan Kumar";  Email = "ishaan@ledgerlab.test"; Balance = "2000000" },
    @{ Name = "Ananya Shetty"; Email = "ananya@ledgerlab.test"; Balance = "1250000" },
    @{ Name = "Rohan Mehta";   Email = "rohan@ledgerlab.test";  Balance = "2500000" }
)

docker exec ledgerlab-postgres psql -U ledgerlab_user -d ledgerlab -c "
INSERT INTO users (name, email, password_hash)
VALUES
('Aarav Sharma', 'aarav@ledgerlab.test', 'seed-only-no-login'),
('Diya Rao', 'diya@ledgerlab.test', 'seed-only-no-login'),
('Ishaan Kumar', 'ishaan@ledgerlab.test', 'seed-only-no-login'),
('Ananya Shetty', 'ananya@ledgerlab.test', 'seed-only-no-login'),
('Rohan Mehta', 'rohan@ledgerlab.test', 'seed-only-no-login')
ON CONFLICT (email) DO NOTHING;
"

if ($LASTEXITCODE -ne 0) {
    throw "Failed to create demo users."
}

$accounts = foreach ($user in $users) {
    $userId = docker exec ledgerlab-postgres psql -U ledgerlab_user -d ledgerlab -t -A -c "SELECT id FROM users WHERE email = '$($user.Email)';"

    if ($LASTEXITCODE -ne 0 -or -not $userId) {
        throw "Could not retrieve user ID for $($user.Email)"
    }

    $body = @{
        userId = $userId.Trim()
        openingBalancePaise = $user.Balance
    } | ConvertTo-Json

    $response = Invoke-RestMethod `
        -Uri "http://localhost:3000/api/accounts" `
        -Method Post `
        -ContentType "application/json" `
        -Body $body

    [PSCustomObject]@{
        User = $user.Name
        AccountId = $response.account.id
        Balance = "₹" + ([long]$user.Balance / 100)
        Status = $response.account.status
    }
}

$accounts | Format-Table -AutoSize
```
> Note: The sample password hashes are placeholders and do not create login credentials. Run this setup only once to avoid creating duplicate accounts.

> **macOS/Linux users:** This script uses PowerShell commands. A Bash version using `curl` is not currently provided.
 
### Try it in two minutes
 
1. Open http://localhost:8080 and go to **Failure Lab**.
2. Choose **Kafka Broker Outage** and press **Run experiment**. It stops the real Kafka container, commits a transfer while Kafka is down, restarts Kafka and verifies the books.
3. Read the six invariant results, then open **Incident Report** to see the evidence-backed analysis for that scenario.
4. Check **Overview** and **Reconciliation** to confirm the books balance.
 
On the **Transfers** page, send a transfer between two existing accounts and press **Retry same request** to see idempotency return the original result instead of moving money twice.

Stop the stack (named volumes are kept):
 
```bash
docker compose down
```
 
> `docker compose down -v` also deletes the database and Kafka volumes. Use it only for a completely fresh start.
 
> The Failure Lab controls containers through the Docker socket. It is intended for local use only (see [Scope and Limitations](#scope-and-limitations)).
 
---

 
## Overview
 
Financial transaction systems must preserve correctness even when requests arrive concurrently, processes crash, databases become unavailable, or messaging infrastructure fails.
 
A successful HTTP response alone does not prove that a transfer is correct. A transfer could be duplicated, partially committed, wrongly reflected in a balance, or inconsistent with downstream projections.
 
LedgerLab implements a double-entry ledger on PostgreSQL, a transactional outbox for reliable event publication, Kafka-based asynchronous processing, independent invariant verification, and a Failure Lab that deliberately injects faults. It does not treat recovery as "the service restarted". It checks whether the system recovered **without violating its financial guarantees**.
 
The project also includes an observability stack, statistical anomaly detection, evidence-grounded incident analysis, a React dashboard, Docker Compose infrastructure and automated CI.
 
## Engineering Highlights
 
| Area | Implementation |
|---|---|
| Financial ledger | Double-entry accounting with integer-paise amounts |
| Transaction safety | PostgreSQL transactions and atomic transfer operations |
| Concurrency | Deterministic account locking and deadlock retry handling |
| Idempotency | Request hashing and database-backed duplicate protection |
| Verification | Six independently checked financial invariants |
| Workload testing | Seeded workloads, request histories and property-based tests |
| Event publishing | Transactional outbox and retryable publisher |
| Event processing | Kafka consumers with database-backed deduplication |
| Recovery | Replay, reconciliation and post-failure verification |
| Fault injection | Six Failure Lab scenarios using Toxiproxy and process control |
| Observability | Prometheus metrics and Grafana dashboards |
| Anomaly detection | Sliding window, EWMA and z-score |
| Incident analysis | Deterministic reports, structured evidence, optional local AI with a grounding validator |
| Infrastructure | Docker Compose with health checks and initialization jobs, verified from a fresh clone |
| Automation | GitHub Actions CI, including a real Kafka broker stop and restart |
 
---
 
## Architecture
 
![LedgerLab architecture](./docs/images/architecture-overview.jpg)
 
LedgerLab separates the financial transaction path from asynchronous event processing and operational monitoring.
 
| Component | Responsibility |
|---|---|
| React frontend | Accounts, transfers, ledger records and operational tools |
| Express API | Validates and processes financial requests |
| PostgreSQL | Accounts, transfers, ledger entries, idempotency records and outbox events |
| Transactional outbox | Persists events atomically with financial transactions |
| Outbox publisher | Publishes pending events to Kafka |
| Apache Kafka (KRaft) | Transports debit and credit events |
| Consumer | Processes events and updates account projections |
| Reconciler | Compares ledger-derived balances with cached balances and projections |
| Independent verifier | Checks the financial invariants using a read-only database role |
| Toxiproxy | Sits between the API and PostgreSQL to inject network faults |
| Failure Lab | Injects faults and verifies recovery |
| Prometheus and Grafana | Metrics and dashboards |
| Incident analysis | Structured incident reports from execution evidence |
 
### Transfer lifecycle
 
```text
                  CLIENT
                    |
                    v
              EXPRESS API
                    |
                    v
          VALIDATION + IDEMPOTENCY
                    |
                    v
          CONCURRENCY CONTROL
                    |
                    v
          POSTGRESQL TRANSACTION
          ----------------------
          | Transfer           |
          | Debit entry        |
          | Credit entry       |
          | Balance updates    |
          | Idempotency record |
          | Outbox event       |
          ----------------------
                    |
                 COMMIT
                    |
          +---------+---------+
          |                   |
          v                   v
     API RESPONSE       OUTBOX PUBLISHER
                              |
                              v
                         APACHE KAFKA
                              |
                    +---------+---------+
                    |                   |
                DEBIT EVENT        CREDIT EVENT
                    |                   |
                    +---------+---------+
                              |
                              v
                       KAFKA CONSUMER
                              |
                              v
                  PROCESSED EVENTS CHECK
                              |
                              v
                   ACCOUNT PROJECTIONS
                              |
                              v
               RECONCILIATION + VERIFICATION
```
 
The financial transaction commits independently of Kafka. The outbox keeps an event available for publication even when Kafka is down.
 
---
 
## Financial Correctness Model
 
### 1. Double-entry ledger
 
Every successful transfer produces one debit entry and one credit entry for the same amount, so total debits always equal total credits. The ledger is the source of truth. Account balance columns are cached values that can be rebuilt from the ledger and checked against it.
 
### 2. Integer money
 
Money is stored as integer paise, never as floating point. For example, ₹100.50 is stored as `10050` paise. Financial arithmetic in the backend uses `BigInt`.
 
### 3. Database-level protection
 
The database enforces important rules itself, so the application cannot bypass them:
 
- Positive transfer amounts and non-negative account balances (`CHECK` constraints).
- A deferred trigger that rejects unbalanced transfers.
- A trigger that makes the ledger append-only.
- Separate database roles: `ledgerlab_user` (migrations), `ledgerlab_app` (restricted application access) and `ledgerlab_verifier` (read-only).
 
Inserting an unbalanced entry directly in SQL is rejected by the database.
 
### 4. The six invariants
 
| ID | Invariant | Meaning |
|---|---|---|
| I1 | Total money conservation | Total balances equal the original opening balances |
| I2 | Debit-credit equality | Total debits equal total credits, and every transfer balances |
| I3 | No negative balances | No account is below zero |
| I4 | Exactly-once financial effect | Each acknowledged transfer has exactly one transfer, one debit and one credit |
| I5 | No partial transfers | Every transfer's ledger entries match its status, amount and accounts |
| I6 | Projection consistency | After recovery, balances and projections agree with the ledger |
 
An independent verifier checks these conditions from database records and recorded execution history. It does not trust the application's own responses.

---
 
## Concurrency and Idempotency
 
### Deterministic account locking
 
Both accounts in a transfer are locked in **ascending account-ID order**. Two opposite transfers therefore acquire locks in the same order and cannot deadlock each other.
 
### Idempotency
 
Clients send an idempotency key with each transfer. LedgerLab combines the key with a hash (fingerprint) of the request body:
 
| Situation | Behaviour |
|---|---|
| Same key, same request | Return the original result |
| Same key, different request body | Reject the request |
| Concurrent duplicate requests | Only one transfer takes effect |
| Retry after an uncertain outcome | Safely resolved by reusing the same key |
 
An advisory lock coordinates requests that share a user and idempotency key.
 
### Retry handling
 
The transfer path retries PostgreSQL deadlock (`40P01`) and serialization failure (`40001`) errors, with at most four attempts. If the application cannot tell whether a commit succeeded, it returns `TRANSFER_COMMIT_OUTCOME_UNKNOWN`, and the client retries with the same idempotency key instead of assuming a rollback.
 
| Error class | Behaviour |
|---|---|
| Invalid amount | Reject |
| Insufficient funds | Reject |
| Duplicate request | Return the original result |
| Deadlock or serialization failure | Retry |
| Database unavailable | Fail cleanly |
 
---
 
## Transactional Outbox and Kafka
 
A database commit and a Kafka publish are two separate operations. Doing them separately leaves failure windows: the database may commit while Kafka publishing fails, or Kafka may receive an event and the application may crash before recording it.
 
### Outbox workflow
 
1. The transfer, ledger entries, balance changes and outbox event commit in one PostgreSQL transaction.
2. A separate publisher claims pending outbox rows with `FOR UPDATE SKIP LOCKED`, so several publishers can run safely.
3. It publishes them to Kafka and acknowledges each outbox row after success.
4. Failures stay eligible for retry, with exponential backoff and jitter.
5. If a publisher dies mid-run, lease recovery makes its events available again.
 
### Kafka event processing
 
Kafka runs in KRaft mode on the topic `ledger.transfer-events.v1`. The publisher emits a debit event keyed by the sender and a credit event keyed by the receiver. The ordering trade-off between the two sides of one transfer is written up in `docs/kafka-architecture.md`.
 
The consumer uses a `processed_events` table with a unique key based on consumer identity and event ID:
 
```text
Receive Kafka event
        |
Begin database transaction
        |
Record event in processed_events (unique key)
        |
Apply projection update
        |
Commit database transaction
        |
Commit Kafka offset
```
 
Kafka delivery is **at-least-once**. Duplicates can occur if publication succeeds but the publisher crashes before acknowledging the outbox row. The consumer's database deduplication prevents duplicate financial effects. The design does not claim exactly-once Kafka delivery. It protects the financial effect through transactional, idempotent processing.
 
### Replay and reconciliation
 
The reconciler compares ledger-derived balances, cached balances and account projections. Projections can be deleted and rebuilt by replaying the topic, then checked against the ledger.
 
---
 
## Testing and Workload Engineering
 
- **Independent verification** of I1 to I6 from database state.
- **Seeded workload generator** that makes transfer workloads reproducible from a seed.
- **History recorder** that logs every request, response, timeout and timestamp, so requests can be correlated with committed ledger rows.
- **Concurrency tests:** 1,000 concurrent transfers cannot overdraw an account, 50 simultaneous duplicates create one transfer, and opposite transfers do not deadlock.
- **Property-based tests** (fast-check) against a reference model of the ledger.
- **Integration tests** with Supertest and a real PostgreSQL and Kafka, including database permission tests that confirm the application role cannot do what it must not do.
- **Unit tests** (Vitest) for every algorithm written for the project.
 
A documented baseline workload used seed `12345`, 10 accounts, 500 requests (450 expected valid, 50 expected invalid), concurrency 25, and recorded 0 unknown outcomes.
 
These are results from recorded project runs, not a performance or production-availability guarantee.
 
---
 
## Failure Lab

The Failure Lab introduces infrastructure failures and checks the system before, during and after recovery. Toxiproxy injects database network faults. Process control and Docker handle the crash and broker scenarios.

![Failure Lab scenarios](./docs/images/frontend-failure-lab.jpg)

| Scenario | Injected failure | What is verified |
|---|---|---|
| Database latency | 200 ms added to PostgreSQL traffic | Request behaviour and recovery |
| Database connection drop | PostgreSQL connection reset mid-transfer | Safe retry with the same idempotency key |
| API crash | API killed before the database `COMMIT` | Rollback, no partial entries, safe retry |
| Consumer crash | Real consumer process killed mid-processing | Kafka redelivery and deduplication |
| Publisher crash | Killed after Kafka accepted the event, before PostgreSQL recorded it | Lease recovery, duplicate delivery, no duplicate financial effect |
| Kafka broker outage | Real Kafka container stopped, then restarted | Transfers still commit, outbox stays pending, then publishes |

A seventh test checks the anomaly detector against injected database latency. All seven run in CI.

After each scenario, the lab confirms the recovery condition and runs all six invariant checks.

![Completed Failure Lab experiment](./docs/images/frontend-failure-lab-experiment.jpg)

The frontend displays the completed experiment, including its execution status, invariant results, execution output and recovery timeline.

The lab also generates a standalone HTML report containing scenario details, baseline, injected fault, recovery confirmation and duration, observed availability where measured, and I1 to I6 results.

![Failure Lab experiment report](./docs/images/failure-lab-experiment.jpg)

### Recorded recovery measurements
 
From a documented consolidated test run:
 
| Scenario | Recovery measurement | Observed operation availability |
|---|---:|---:|
| Database latency | 8.86 ms | 100% (1/1) |
| Database connection drop | 220.05 ms | 50% (1/2) |
| API crash | 296.20 ms | 50% (1/2) |
| Consumer crash | 5,705.13 ms | Not measured |
| Publisher crash | 2,205.68 ms | Not measured |
| Kafka broker outage | 15,694.62 ms | 100% (1/1) |
 
Recovery measurements use scenario-specific start and end conditions and vary between runs. Availability values are operation-level observations, not continuous uptime percentages. Consumer and publisher availability was not measured because those scenarios have no meaningful availability probe.
 
**Result:** all six scenarios pass their recovery tests, with all six invariants passing after recovery.
 
Scenarios are defined as steps with dependencies (start workload, inject fault, wait, remove fault, wait for recovery, run checker) and ordered with a DAG and topological sort that also rejects cycles.
 
---
 
## Naive Mode vs Safe Mode
 
A flag enables **naive mode**, a deliberately weaker implementation with no account locking and no idempotency. It exists so the checker has a real bug to catch, and so the cost of correctness can be measured.
 
The same seeded workload (seed `12345`, 100 requests, concurrency 5) runs against both modes:
 
| | Naive | Safe |
|---|---:|---:|
| p50 latency | 42.06 ms | 79.77 ms |
| p95 latency | 112.59 ms | 203.97 ms |
| p99 latency | 211.21 ms | 250.49 ms |
| Successful / rejected | 90 / 10 | 90 / 10 |
| Invariant verification | Not verified in this run | **6/6 PASS** |
 
Naive mode is faster because it skips the safeguards. In this run, correctness costs roughly 2x at p50: locking, the idempotency record, and writing the ledger and outbox in one transaction. This is a single-run benchmark that shows the shape of the trade-off.
 
---
 
## Observability and Anomaly Detection
 
The API exposes metrics at `http://localhost:3000/metrics`. Prometheus collects them and Grafana visualizes them.
 
**Monitored:** HTTP request count, request latency, HTTP errors, outbox backlog, Kafka consumer lag, reconciliation mismatches and anomaly measurements. Each transfer also carries a correlation ID that is stored with the transfer and carried into events and reports. Full distributed tracing (for example OpenTelemetry) was not implemented.
 
![Prometheus metrics](./docs/images/prometheus-metrics.jpg)
 
The provisioned **LedgerLab System Health** Grafana dashboard shows P95 latency, HTTP error rate, outbox backlog, Kafka consumer lag, reconciliation mismatches, anomaly status and anomaly events.
 
![Grafana LedgerLab dashboard](./docs/images/grafana-dashboard.jpg)
 
### Statistical anomaly detection
 
| Technique | Purpose |
|---|---|
| Sliding window | Maintains recent observations |
| EWMA | Smooths observations with an exponentially weighted moving average |
| Z-score | Identifies statistical deviations |
| Anomaly detector | Coordinates the logic, with a warm-up period before judging behaviour |
 
All three were written for this project. The detector was tested against 200 ms of injected PostgreSQL latency: it established a baseline, injected the latency through Toxiproxy, observed request latency, flagged the anomaly and recorded the detection delay. An isolated run detected it in about 7.1 seconds, and later full-suite runs recorded different delays, which shows that detection time depends on runtime conditions and sampling.
 
The detector validates database-latency anomalies specifically. It reports unusual behaviour and does not repair anything automatically.
 
---
 
## AI-Assisted Incident Analysis
 
After each Failure Lab run, LedgerLab collects structured **evidence** with an ID per item (`EV-001`, `EV-002`, and so on): timeline entries, metrics, anomaly readings and log excerpts.
 
```text
Failure Lab execution
        |
Structured evidence collection
        |
Deterministic incident report      <- main path
        |
Optional local AI analysis (Ollama, qwen2.5:3b)
        |
Grounding validation
        |
Accepted / Rejected
```
 
The grounding validator accepts an AI claim only if it references real evidence IDs and its numbers match the underlying evidence. Unsupported claims are rejected. The AI layer is read-only: it never executes transfers, changes balances or controls financial operations, and reports are still produced without it.
 
Reports are stored under `backend/reports/` (`failure-lab/*.html`, and `incident-analysis/` with scenario JSON, AI analysis JSON and `evaluation-summary.json`).
 
The six scenario analyses were reviewed against their evidence. This is not presented as a statistically established accuracy or hallucination-rate benchmark.
 
---
 
## Frontend
 
A React dashboard with six pages. It displays server-computed numbers and does no financial metric math in the browser.
 
**1. Overview.** System status, performance metrics, the six invariants and the naive-vs-safe comparison.
 
![LedgerLab overview](./docs/images/frontend-overview.jpg)
 
**2. Transfers.** Send a transfer, see the idempotency key and raw server response, and use **Retry same request** to demonstrate idempotency.
 
![Transfers](./docs/images/frontend-transfers.jpg)
 
**3. Ledger Explorer.** All debit and credit entries with server-side paging (50 per page), transfer ID search, totals across all matching entries, and a debits-equal-credits check.
 
![Ledger Explorer](./docs/images/frontend-ledger-explorer.jpg)
 
**4. Reconciliation.** Ledger vs cached balance vs projection, with an issue breakdown and a **Run reconciliation** button.
 
![Reconciliation](./docs/images/frontend-reconciliation.jpg)
 
**5. Failure Lab.** Choose a scenario and run it. The page shows the run ID, duration, six invariant results, execution output, the HTML report and the recovery timeline.
 
![Failure Lab](./docs/images/frontend-failure-lab.jpg)
 
**6. Incident Report.** Select a scenario to see the incident overview, invariant results, deterministic root cause, AI assessment with grounding status, and the collected evidence.
 
![Incident Report](./docs/images/frontend-incident-report.jpg)
 
---
 
## Algorithms Implemented
 
Each has a real job in the system and unit tests.
 
| Algorithm or structure | Where it is used |
|---|---|
| Request hashing (fingerprinting) | Detects the same idempotency key with a different body |
| Lock ordering | Prevents deadlocks between opposite transfers |
| Hash-map correlation | Matches client requests to ledger rows in the recorded history |
| Interval analysis | Finds duplicates, gaps and unavailability windows |
| Min-heap | Schedules outbox retries with exponential backoff and jitter |
| Sorted merge scan | Reconciles ledger, balances and projections |
| DAG with topological sort and cycle detection | Orders Failure Lab scenario steps |
| HDR-style latency histogram | Computes p50, p95 and p99 |
| Sliding window, EWMA and z-score | Detects anomalies |
| Seeded pseudo-random generator | Makes workloads reproducible from a seed |
 
---
 
## Technology Stack
 
| Category | Technologies |
|---|---|
| Backend | Node.js, TypeScript, Express 5 |
| Frontend | React |
| Database | PostgreSQL 17 |
| Event streaming | Apache Kafka 4.4.0 (KRaft) |
| Fault injection | Toxiproxy |
| Monitoring | Prometheus, Grafana 12.1 |
| Testing | Vitest, fast-check, Supertest |
| Containers | Docker, Docker Compose |
| CI | GitHub Actions |
| AI analysis | Optional local Ollama integration |
 
---
 
## Verification and CI
 
### Run the tests locally
 
With the stack running (`docker compose up -d`):
 
```bash
cd backend
npm ci
npm run test:ci      # runs the test suite and exits
npx tsc --noEmit     # TypeScript check
```
 
`npm test` runs the complete test and Failure Lab workflow and then **starts the Failure Lab server**, so it does not exit like a normal CI command. Use `npm run test:ci` for a run that finishes. On the host, set `TOXIPROXY_API_URL=http://127.0.0.1:8474` for the tests that use Toxiproxy.
 
### Individual Failure Lab scenarios
 
```bash
npx vitest run tests/integration/failure-lab.database-latency.test.ts
npx vitest run tests/integration/failure-lab.database-connection-drop.test.ts
npx vitest run tests/integration/failure-lab.api-crash.test.ts
npx vitest run tests/integration/failure-lab.consumer-crash.test.ts
npx vitest run tests/integration/failure-lab.publisher-crash.test.ts
npx vitest run tests/integration/failure-lab.kafka-broker-outage.test.ts
```
 
### Continuous Integration
 
`.github/workflows/ci.yml` runs on every push and pull request to `main`:
 
1. Starts PostgreSQL 17, Toxiproxy and a real Kafka 4.4 container.
2. Creates the restricted database roles and runs migrations.
3. Builds the backend and frontend, and both Docker images.
4. Runs the unit and integration tests.
5. Runs each Failure Lab scenario, including the real Kafka stop and restart, and fails the build if a test or invariant check fails.
 
CI builds the Docker images and runs the tests. The complete Docker Compose stack was verified separately, from a fresh clone, on a local machine.
 
![GitHub Actions](./docs/images/github-actions.jpg)
 
---
 
## Project Structure
 
```text
LedgerLab/
├── .github/workflows/ci.yml
├── compose.yaml                    # Application services (includes infra/compose.yaml)
├── backend/
│   ├── Dockerfile
│   ├── migrations/                 # 001 to 011
│   ├── src/
│   │   ├── config/  db/  routes/  services/
│   │   ├── failure-lab/            # nemesis, scenarios, Toxiproxy client, reports
│   │   ├── history/  workload/     # recorder, analysis, seeded workloads
│   │   ├── verifier/               # independent invariant checks I1 to I6
│   │   ├── observability/          # metrics, sliding window, EWMA, z-score
│   │   ├── incident-analysis/      # evidence, reports, Ollama client, grounding validator
│   │   ├── replay/                 # projection replay and reconciliation
│   │   ├── publisher.ts  consumer.ts  server.ts  app.ts
│   ├── tests/                      # unit, integration, helpers
│   ├── reports/                    # failure-lab HTML, incident-analysis JSON
│   ├── workloads/  scripts/
├── frontend/                       # React dashboard (6 pages)
├── infra/
│   ├── compose.yaml                # Postgres, Kafka, Toxiproxy, Prometheus, Grafana
│   ├── init-db-users.sh            # creates restricted database roles
│   ├── toxiproxy.json
│   ├── grafana/  prometheus/
└── docs/                           # design notes, decisions, benchmarks, images
```
 
---
 
## Engineering Documentation
 
| Document | Coverage |
|---|---|
| `requirements.md` | Functional requirements and scope |
| `design.md`, `architecture.md` | System design and architecture |
| `invariants.md` | Financial correctness guarantees |
| `decisions.md` | Engineering decisions and trade-offs |
| `database-testing.md` | Database constraint and trigger tests |
| `property-based-testing.md` | Property-based verification |
| `naive-vs-safe-comparison.md` | Safe and naive implementation comparison |
| `benchmark-results.md` | Workload and benchmark results |
| `transactional-outbox.md` | Outbox design |
| `outbox-failure-testing.md`, `outbox-benchmark-results.md` | Outbox failure experiments and results |
| `kafka-architecture.md` | Topics, partitions and ordering trade-offs |
| `idempotent-consumer.md` | Consumer deduplication |
| `account-projections.md`, `projection-recovery.md` | Projections, replay and recovery |
 
---
 
## Troubleshooting
 
| Symptom | Likely cause and fix |
|---|---|
| Compose fails with a missing env file | Copy both `.env.example` files to `.env` (see Quick Start) |
| Port already in use | Another service uses 3000, 3001, 5433, 8080, 9090 or 9092. Stop it or change the host port |
| Slow first start | Images are building and PostgreSQL and Kafka are initializing. Watch `docker compose ps` |
| Dashboard loads but panels are empty | The API is not healthy yet. Run `docker compose logs api` |
| `$'\r': command not found` in a shell script | Windows line endings. `.gitattributes` forces LF for `*.sh`. Re-clone if your copy predates it |
| Want a completely fresh database | `docker compose down -v`, then `docker compose up -d --build` |
 
---
 
## Scope and Limitations
 
LedgerLab is an engineering project that demonstrates financial correctness, distributed-system behaviour and recovery testing.
 
- It runs locally through Docker Compose and is not a cloud-hosted production service.
- It uses a single PostgreSQL instance and a single-broker Kafka cluster. Multi-node replication and failover are out of scope.
- **The Failure Lab mounts the Docker socket** so scenarios can stop and start containers. That is root-equivalent access to the host's Docker, so it should never be exposed on a public network.
- There is no authentication or multi-tenancy. The dashboard and API assume a trusted local user.
- Kafka uses at-least-once publication with idempotent database processing, not exactly-once delivery.
- Availability figures come from recorded test operations, not continuous uptime measurements.
- Benchmarks are single runs that show the shape of the trade-off, not production capacity.
- Anomaly detection is validated against database latency only and does not repair infrastructure.
- AI incident analysis is optional, evidence-grounded and read-only.
- Distributed tracing was not implemented.
- It is not a production banking platform and has had no production security, compliance or high-availability review.
 
---
 
## Closing
 
LedgerLab was built around one question:
 
**When a financial system faces concurrency, retries, process crashes or infrastructure outages, can it recover without creating, losing or duplicating money?**
 
The answer is tested through database constraints, transaction design, idempotency, event-processing safeguards, independent verification and controlled failure experiments. The goal is not just to show that the services run. It is to show that the financial state stays correct when parts of the system fail.
 
Built by [Vennela Shetty](https://github.com/VennelaSshetty).
 
