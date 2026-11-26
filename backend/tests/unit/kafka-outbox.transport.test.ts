
import { describe, it, expect } from "vitest";
import { KafkaOutboxTransport } from "../../src/services/kafka-outbox.transport";
import type { OutboxEvent } from "../../src/services/outbox-publisher.service";

interface SentRecord {
  topic: string;
  messages: {
    key: string;
    value: string;
  }[];
}

class ControlledKafkaProducer {
  readonly sentRecords: SentRecord[] = [];

  private sendCount = 0;
  failOnSendNumber: number | undefined = 2;

  async connect(): Promise<void> {}

  async disconnect(): Promise<void> {}

  async send(record: SentRecord): Promise<unknown> {
    this.sendCount++;
    this.sentRecords.push(record);

    if (this.sendCount === this.failOnSendNumber) {
      throw new Error("Simulated Kafka publication failure");
    }

    return [];
  }
}

const outboxEvent: OutboxEvent = {
  id: "outbox-123",
  transfer_id: "transfer-456",
  event_type: "TRANSFER_COMPLETED",
  attempts: 0,
  occurred_at: new Date("2026-11-26T07:10:01.241Z"),
  payload: {
    transferId: "transfer-456",
    fromAccountId: "account-sender",
    toAccountId: "account-receiver",
    amountPaise: "50000",
  },
};

describe("KafkaOutboxTransport", () => {
  it("retries partial publishing with stable event IDs", async () => {
    const producer = new ControlledKafkaProducer();
    const transport = new KafkaOutboxTransport(producer);

    await transport.connect();

    // First attempt: debit succeeds, credit fails.
    await expect(
      transport.publish(outboxEvent),
    ).rejects.toThrow("Simulated Kafka publication failure");

    expect(producer.sentRecords).toHaveLength(2);

    const firstDebit = JSON.parse(
      producer.sentRecords[0].messages[0].value,
    );

    const firstCredit = JSON.parse(
      producer.sentRecords[1].messages[0].value,
    );

    expect(firstDebit.eventId).toBe("outbox-123:DEBIT");
    expect(firstDebit.eventType).toBe("ACCOUNT_DEBITED");
    expect(firstDebit.accountId).toBe("account-sender");
    expect(firstDebit.occurredAt).toBe("2026-11-26T07:10:01.241Z");

    expect(firstCredit.eventId).toBe("outbox-123:CREDIT");
    expect(firstCredit.eventType).toBe("ACCOUNT_CREDITED");
    expect(firstCredit.accountId).toBe("account-receiver");
    expect(firstCredit.occurredAt).toBe("2026-11-26T07:10:01.241Z");

    // Restore availability and retry the same outbox event.
    producer.failOnSendNumber = undefined;

    await transport.publish(outboxEvent);

    expect(producer.sentRecords).toHaveLength(4);

    const retriedDebit = JSON.parse(
      producer.sentRecords[2].messages[0].value,
    );

    const retriedCredit = JSON.parse(
      producer.sentRecords[3].messages[0].value,
    );

    // The retry must reuse the original deterministic IDs.
    expect(retriedDebit.eventId).toBe(firstDebit.eventId);
    expect(retriedCredit.eventId).toBe(firstCredit.eventId);

    expect(retriedDebit.eventType).toBe("ACCOUNT_DEBITED");
    expect(retriedCredit.eventType).toBe("ACCOUNT_CREDITED");

    expect(retriedDebit.amountPaise).toBe("50000");
    expect(retriedCredit.amountPaise).toBe("50000");

    expect(producer.sentRecords[0].messages[0].key).toBe(
      "account-sender",
    );

    expect(producer.sentRecords[1].messages[0].key).toBe(
      "account-receiver",
    );

    await transport.disconnect();
  });
});
