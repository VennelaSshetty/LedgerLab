# Kafka Architecture

## 1. Infrastructure

LedgerLab uses Apache Kafka 4.4.0 in KRaft mode.

The Docker Compose configuration runs a single node with both broker
and controller roles.

- Node ID: 1
- Process roles: broker, controller
- Controller quorum: 1@kafka:9093
- Internal listener: kafka:29092
- External listener: 127.0.0.1:9092
- Controller listener: 9093
- Default topic partitions: 3
- Automatic topic creation: disabled
- Kafka data volume: ledgerlab_kafka_data

The broker uses PLAINTEXT listeners and is intended for local development,
not production deployment.

## 2. Topics

The normal application topic is:

`ledger.transfer-events.v1`

The topic is configured with:

- 3 partitions
- Replication factor: 1
- Minimum in-sync replicas: 1
- Retention: 7 days
- Cleanup policy: delete

The single-broker configuration is suitable for local development and
testing, but does not provide broker-level high availability.

Additional topics are used for isolated Failure Lab and consumer recovery
tests. These are not substitutes for the normal application topic.

## 3. Client and producer

The application uses:

`@confluentinc/kafka-javascript`

The outbox transport is implemented in:

`src/services/kafka-outbox.transport.ts`

The producer is configured with:

- Idempotent producer enabled
- `acks = -1`
- `maxInFlightRequests = 5`
- Automatic topic creation disabled

The producer reads broker and topic configuration from environment
variables.

## 4. Event contract

The event schema currently uses version 1.

Each account-transfer event contains:

| Field | Meaning |
|---|---|
| schemaVersion | Event schema version |
| eventId | Outbox event ID with DEBIT or CREDIT suffix |
| eventType | ACCOUNT_DEBITED or ACCOUNT_CREDITED |
| transferId | Transfer UUID |
| accountId | Affected account UUID |
| amountPaise | Positive integer represented as a string |
| occurredAt | ISO timestamp |

Money is represented as a decimal integer string in paise. This avoids
JavaScript floating-point precision issues.

A completed transfer produces two events:

- ACCOUNT_DEBITED for the source account
- ACCOUNT_CREDITED for the destination account

The event IDs are derived from the outbox event ID:

- `<outbox-id>:DEBIT`
- `<outbox-id>:CREDIT`

## 5. Partitioning and ordering

The producer uses `accountId` as the Kafka message key.

Consequently, events for the same account are routed to the same
partition, preserving their order within that partition.

The debit and credit events of one transfer have different account IDs.
They may therefore be routed to different partitions.

Kafka does not provide a global ordering guarantee across partitions.
The application must not depend on debit and credit events being
observed together or in a globally ordered sequence.

The producer sends the debit event first and then the credit event.
These are separate sends, not one atomic Kafka transaction.

If publication fails partway through, the outbox publisher retries.
Consumers must therefore tolerate duplicate delivery.

## 6. Consumer

The normal consumer is implemented in:

`src/services/account-transfer.consumer.ts`

Its configuration includes:

- Consumer group: `ledgerlab-account-projections-v1`
- Application consumer name: `account-projections-v1`
- Automatic offset commits disabled
- Offset reset policy: earliest
- Concurrent message processing: 1 per consumer instance

The consumer validates each message before processing it.

PostgreSQL processing must complete successfully before the Kafka offset
is committed. The committed offset represents the next message to read.

The Kafka group ID manages Kafka partition assignments and offsets.
The application consumer name identifies processed events in PostgreSQL.

## 7. Important delivery guarantee

The system uses at-least-once delivery with application-level
idempotent processing.

Producer idempotence alone does not make the complete outbox-to-consumer
workflow exactly once.

The consumer's PostgreSQL transaction and processed-event uniqueness
constraint prevent repeated delivery from repeating database effects.