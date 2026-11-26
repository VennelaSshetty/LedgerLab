
# Account Statements and Running Balance Projections

## 1. Overview

LedgerLab uses PostgreSQL as the source of truth for financial data. Account statements and running-balance projections are read models built from account-level transfer events consumed through Kafka.

The system maintains two projections:

- **Account statements:** A transaction history for each account.
- **Running balance projections:** The latest calculated balance for each account.

These projections do not replace the ledger. They can be reconstructed from the authoritative ledger entries and opening balances.

## 2. Account Statement Model

The `account_statement_entries` table stores one row for each processed account-level transfer event.

Each statement entry records:

- Account ID
- Event ID
- Source ledger entry ID
- Transfer ID
- Entry type (`DEBIT` or `CREDIT`)
- Amount in paise
- Ledger entry sequence
- Transaction occurrence timestamp
- Historical running balance after that entry

The unique constraints prevent duplicate statement entries and ensure that a ledger entry cannot produce multiple statement rows.

## 3. Running Balance Model

The `account_balance_projections` table stores the latest calculated balance for each account.

It contains:

- Account ID
- Current projected balance in paise
- Last processed ledger entry sequence represented by the projection
- Last update timestamp

The initial balance comes from `account_opening_balances`. An account with no ledger entries starts with its opening balance and sequence zero.

## 4. Running Balance Calculation

All monetary values are stored as PostgreSQL `BIGINT` values in paise.

For a particular ledger entry, the historical running balance is:

    Opening Balance + Credits - Debits

Only ledger entries for the same account with an `entry_sequence` less than or equal to the current entry's sequence are included.

The latest account projection is recalculated from the opening balance and all authoritative ledger entries.

The implementation uses JavaScript `BigInt` and PostgreSQL `NUMERIC` for intermediate calculations to preserve precision. It checks that calculated balances are non-negative and do not exceed the signed BIGINT maximum.

## 5. Event Ordering

Kafka messages are partitioned using the account ID as the message key. This routes events for the same account to the same partition.

However, Kafka partitioning alone does not guarantee chronological publication when multiple outbox publishers claim events concurrently.

LedgerLab therefore uses `ledger_entries.entry_sequence` as the authoritative ordering mechanism.

The sequence is allocated when ledger entries are inserted. Account-level transfer writes are serialized using account row locks, so new entries for the same account receive their sequence values in the serialized write order.

Sequence gaps are allowed. Existing historical entries receive sequence values during migration; their original chronological order cannot be reconstructed from those newly assigned values.

## 6. Out-of-Order Event Processing

The consumer does not assume that Kafka arrival order represents ledger order.

When an event arrives, the handler:

1. Identifies the authoritative ledger entry using the transfer ID, account ID and entry type.
2. Validates the event amount against the ledger entry.
3. Calculates the historical statement balance using the ledger entry sequence.
4. Inserts the account statement entry.
5. Recalculates the latest account balance projection from the authoritative ledger.

This allows an older event to be processed after a newer event without incorrectly incrementing the latest balance.

## 7. Transactional and Idempotency Guarantees

Event processing uses a PostgreSQL transaction.

The following operations occur within the same transaction:

- Recording the event in `processed_events`.
- Inserting the account statement entry.
- Initializing or updating the running balance projection.

If processing fails, all database changes are rolled back.

The `(consumer_name, event_id)` primary key prevents duplicate event processing. Kafka offsets are committed only after successful database processing.

This provides effectively-once database effects through idempotent processing and at-least-once message delivery. It does not provide distributed exactly-once transactions across Kafka and PostgreSQL.

## 8. Financial Precision and Integrity

- Monetary values are represented as integer paise.
- No floating-point arithmetic is used for money.
- PostgreSQL BIGINT limits are checked before storing calculated balances.
- Negative projected balances are rejected.
- Ledger entries remain the authoritative financial record.
- Statement and balance projections can be rebuilt from opening balances and ledger entries.

## 9. Verification

Projection correctness is covered by integration tests for:

- Debit and credit events.
- Duplicate event delivery.
- Transaction rollback on processing failure.
- Concurrent events affecting the same account.
- Out-of-order event processing.
- Opening balance handling.
- Exact integer precision.
- BIGINT maximum and overflow boundaries.

The real Kafka integration flow was also verified from transfer creation through outbox publication, consumer processing and PostgreSQL projection updates.
