
# Idempotent Kafka Consumer

## 1. Overview

LedgerLab uses Apache Kafka to distribute account-level transfer events produced through the transactional outbox.

Kafka provides at-least-once delivery in this architecture. A message may be delivered more than once, so the consumer uses PostgreSQL to prevent duplicate database effects.

The consumer processes `ACCOUNT_DEBITED` and `ACCOUNT_CREDITED` events independently.

## 2. Processed Events

The `processed_events` table records successfully processed events.

Its primary key is:

`(consumer_name, event_id)`

This uniqueness constraint prevents the same event from being processed more than once by the same logical consumer.

Including `consumer_name` allows independent consumers to process the same event for different purposes.

The table stores the event type and processing timestamp. The application role has SELECT and INSERT permissions, but cannot update or delete processing records.

## 3. Atomic Processing

Event processing and the corresponding database effect share one PostgreSQL transaction.

The processing sequence is:

1. Begin a database transaction.
2. Insert the event ID into `processed_events`.
3. If the insert conflicts with an existing key, treat the event as a duplicate and skip the business effect.
4. Otherwise, execute the event handler using the same database transaction.
5. Commit the transaction.

If the handler fails, both the processed-event record and the database effect are rolled back.

This ensures that an event cannot be recorded as successfully processed while its database effect remains incomplete.

## 4. Kafka Offset Management

Automatic offset commits are disabled.

The consumer:

1. Receives and validates a Kafka message.
2. Processes it through the PostgreSQL transaction.
3. Waits for the database transaction to commit successfully.
4. Commits the next Kafka offset (`message.offset + 1`).

If validation or database processing fails, the offset is not committed and Kafka can redeliver the message.

If the database commit succeeds but the Kafka offset commit fails, the message may be delivered again. The processed-event uniqueness constraint identifies the duplicate, skips the business effect, and allows the offset to be committed.

## 5. Delivery Semantics

The system provides at-least-once Kafka delivery with effectively-once database effects per consumer identity.

It does not provide true end-to-end exactly-once processing across PostgreSQL and Kafka because their transactions are not coordinated.

The design relies on:
- Stable event IDs across producer retries.
- PostgreSQL uniqueness constraints.
- Atomic processing records and database effects.
- Manual Kafka offset commits after database commits.

External side effects are not covered by this database guarantee.

## 6. Testing

The implementation is tested for:

- First-time event processing.
- Duplicate event delivery.
- Transaction rollback after handler failure.
- Successful retry after rollback.
- Concurrent duplicate deliveries.
- Kafka offset commit failure followed by redelivery.
- Consumer restart followed by redelivery.

PostgreSQL integration tests use real database transactions and controlled database effects. Kafka offset behaviour is tested using consumer test doubles; these tests do not replace live-broker crash and recovery testing.
