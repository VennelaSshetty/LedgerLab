import { describe, expect, it } from "vitest";
import { deserializeAccountTransferEvent } from "../../src/services/account-transfer-event.validator";

const validEvent = {
  schemaVersion: 1,
  eventId: "550e8400-e29b-41d4-a716-446655440000:DEBIT",
  eventType: "ACCOUNT_DEBITED",
  transferId: "550e8400-e29b-41d4-a716-446655440001",
  accountId: "550e8400-e29b-41d4-a716-446655440002",
  amountPaise: "900719925474099312345",
  occurredAt: "2026-11-26T09:55:09.263Z",
};

describe("deserializeAccountTransferEvent", () => {
  it("accepts a valid event and preserves the exact amount string", () => {
    const event = deserializeAccountTransferEvent(JSON.stringify(validEvent));

    expect(event).toEqual(validEvent);
    expect(event.amountPaise).toBe("900719925474099312345");
    expect(typeof event.amountPaise).toBe("string");
  });

  it("rejects malformed JSON", () => {
    expect(() => deserializeAccountTransferEvent("{invalid")).toThrow(
      "malformed JSON",
    );
  });

  it("rejects unsupported schema versions", () => {
    expect(() =>
      deserializeAccountTransferEvent(
        JSON.stringify({ ...validEvent, schemaVersion: 2 }),
      ),
    ).toThrow("schemaVersion");
  });

  it("rejects unsupported event types", () => {
    expect(() =>
      deserializeAccountTransferEvent(
        JSON.stringify({ ...validEvent, eventType: "TRANSFER_COMPLETED" }),
      ),
    ).toThrow("eventType");
  });

  it("rejects invalid UUID identifiers", () => {
    expect(() =>
      deserializeAccountTransferEvent(
        JSON.stringify({ ...validEvent, accountId: "not-a-uuid" }),
      ),
    ).toThrow("accountId");
  });

  it("rejects an event ID suffix that disagrees with event type", () => {
    expect(() =>
      deserializeAccountTransferEvent(
        JSON.stringify({
          ...validEvent,
          eventId: validEvent.eventId.replace(":DEBIT", ":CREDIT"),
        }),
      ),
    ).toThrow("suffix");
  });

  it.each(["0", "-10", "1.5", "01", "1e6", "abc"])(
    "rejects invalid amountPaise: %s",
    (amountPaise) => {
      expect(() =>
        deserializeAccountTransferEvent(
          JSON.stringify({ ...validEvent, amountPaise }),
        ),
      ).toThrow("amountPaise");
    },
  );

  it("rejects invalid timestamps", () => {
    expect(() =>
      deserializeAccountTransferEvent(
        JSON.stringify({ ...validEvent, occurredAt: "not-a-date" }),
      ),
    ).toThrow("occurredAt");
  });

  it("rejects timestamps that are not canonical ISO strings", () => {
    expect(() =>
      deserializeAccountTransferEvent(
        JSON.stringify({
          ...validEvent,
          occurredAt: "2026-11-26T09:55:09Z",
        }),
      ),
    ).toThrow("occurredAt");
  });
});