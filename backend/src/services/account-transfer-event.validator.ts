import type { AccountTransferEvent } from "./kafka-outbox.transport";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_ID_REGEX =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(DEBIT|CREDIT)$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deserializeAccountTransferEvent(
  raw: string,
): AccountTransferEvent {
  let value: unknown;

  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Invalid Kafka event: malformed JSON");
  }

  if (!isRecord(value)) {
    throw new Error("Invalid Kafka event: expected an object");
  }

  const {
    schemaVersion,
    eventId,
    eventType,
    transferId,
    accountId,
    amountPaise,
    occurredAt,
  } = value;

  if (schemaVersion !== 1) {
    throw new Error("Invalid Kafka event: unsupported schemaVersion");
  }

  if (
    typeof eventId !== "string" ||
    typeof eventType !== "string" ||
    typeof transferId !== "string" ||
    typeof accountId !== "string" ||
    typeof amountPaise !== "string" ||
    typeof occurredAt !== "string"
  ) {
    throw new Error("Invalid Kafka event: missing or invalid fields");
  }

  if (
    eventType !== "ACCOUNT_DEBITED" &&
    eventType !== "ACCOUNT_CREDITED"
  ) {
    throw new Error("Invalid Kafka event: unsupported eventType");
  }

  const eventIdMatch = EVENT_ID_REGEX.exec(eventId);

  if (!eventIdMatch) {
    throw new Error("Invalid Kafka event: eventId must contain a UUID and suffix");
  }

  const expectedSuffix =
    eventType === "ACCOUNT_DEBITED" ? "DEBIT" : "CREDIT";

  if (eventIdMatch[2].toUpperCase() !== expectedSuffix) {
    throw new Error("Invalid Kafka event: eventId suffix does not match eventType");
  }

  if (!UUID_REGEX.test(transferId)) {
    throw new Error("Invalid Kafka event: invalid transferId");
  }

  if (!UUID_REGEX.test(accountId)) {
    throw new Error("Invalid Kafka event: invalid accountId");
  }

  if (!/^[1-9]\d*$/.test(amountPaise)) {
    throw new Error("Invalid Kafka event: amountPaise must be a positive integer string");
  }

  if (
    !Number.isFinite(Date.parse(occurredAt)) ||
    new Date(occurredAt).toISOString() !== occurredAt
  ) {
    throw new Error("Invalid Kafka event: occurredAt must be an ISO timestamp");
  }

  return {
    schemaVersion: 1,
    eventId,
    eventType,
    transferId,
    accountId,
    amountPaise,
    occurredAt,
  };
}