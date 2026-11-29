# Projection Processing, Reconciliation and Recovery

## 1. Purpose

LedgerLab maintains account read models from account-transfer events.

The two projection models are:

- Account statement entries
- Account balance projections

The ledger remains the authoritative financial record. Projections are
rebuildable read models.

## 2. Consumer processing and idempotency

The consumer validates incoming messages using:

`src/services/account-transfer-event.validator.ts`

The validator checks:

- Valid JSON object
- Supported schema version
- Required event fields
- Supported event type
- UUID formats
- Event ID suffix matching the event type
- Positive integer amountPaise string
- Valid ISO timestamp

Processed-event tracking is implemented in:

`src/services/processed-event.service.ts`

The `processed_events` table uses the uniqueness key:

`(consumer_name, event_id)`

This prevents the same logical event from applying its database effects
more than once for a given application consumer.

## 3. Database transaction boundary

Processing follows this sequence:

1. Receive a Kafka message.
2. Validate and deserialize the event.
3. Begin PostgreSQL processing.
4. Insert the processed-event marker.
5. Apply statement and projection changes.
6. Commit the PostgreSQL transaction.
7. Commit the next Kafka offset.

The processed marker and handler effects are committed in the same
PostgreSQL transaction.

If processing fails, the transaction rolls back and the Kafka offset
is not committed.

If PostgreSQL commits but the Kafka offset commit fails, Kafka may
redeliver the event. The processed-event uniqueness constraint makes
the redelivery safe.

This is at-least-once delivery with idempotent database effects, not
a claim of universal exactly-once delivery.

## 4. Statement and balance projections

The event handler is implemented in:

`src/services/account-statement.handler.ts`

It applies debit and credit events to account statement entries.

Balance projections are recalculated from:

- Account opening balance
- Ledger entries

The ledger is the source of truth. The projection is not an independent
financial authority.

Duplicate events must not create duplicate statement effects.

## 5. Reconciliation

The reconciliation runner is:

`src/replay/run-projection-reconciliation.ts`

Reconciliation compares the expected ledger-derived account state with:

- Cached account balances
- Account balance projections

It also checks statement consistency against ledger entries.

The reconciliation process uses a sorted merge approach to compare
records efficiently, rather than repeatedly scanning the full data set.

Reconciliation reports account counts, consistent accounts, and
detected issues.

It is a verification mechanism; it does not silently make the ledger
correct by modifying authoritative financial records.

## 6. Replay

The replay runner is:

`src/replay/run-projection-replay.ts`

Replay uses a separate consumer group and application consumer identity.
It starts reading from the earliest available offset and uses the
existing event validation and processing logic.

The replay runner captures partition end offsets and waits for committed
offsets to reach those targets before reporting catch-up completion.

PostgreSQL processing commits before the replay consumer commits
the corresponding Kafka offset.

Replay rebuilds the supported projection models from events available
in Kafka.

Kafka retention is configured for seven days. Events no longer available
in Kafka cannot be reconstructed from that topic alone. Historical
ledger records that never entered Kafka are also outside Kafka replay's
recovery scope.

## 7. Recovery testing

Consumer recovery testing is implemented in:

`tests/integration/consumer-recovery-kafka.test.ts`

The test uses a dedicated Kafka topic and consumer group.

It publishes debit and credit events while the test consumer is stopped,
then starts the actual consumer and verifies that the backlog is
processed.

The test verifies processed-event records, statement entries, and
balance projections without duplicate processing.

The test publishes directly to its dedicated Kafka topic. It tests
consumer backlog recovery, while outbox publisher retry and failure
behaviour are covered separately by outbox publisher tests.

Unit and integration tests also cover:

- Offset commit after successful processing
- No offset commit after processing failure
- Invalid and missing message values
- Duplicate event delivery
- Transaction rollback
- Redelivery after offset commit failure
- Consumer restart and duplicate delivery
- Concurrent duplicate processing

These tests exercise recovery behaviour; they should not be described
as proof that every possible operating-system or infrastructure crash
has been tested.

## 8. Verification record

Verification snapshot from 29 November 2026:

- TypeScript typecheck: passed
- Full test suite: 42 test files passed
- Tests passed: 286
- Real Kafka consumer downtime recovery test: passed
- Processed events: 22
- Account statement entries: 22
- Account balance projections: 22
- Accounts reconciled: 48
- Consistent accounts: 48
- Reconciliation issues: 0

These figures describe the observed verification run, not permanent
runtime guarantees.