import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  process: vi.fn(),
}));

vi.mock("../../src/services/processed-event.service", () => ({
  processAccountTransferEvent: mocks.process,
}));

import { createAccountTransferConsumer } from "../../src/services/account-transfer.consumer";
import type { AccountTransferEvent } from "../../src/services/kafka-outbox.transport";

const TEST_TOPIC =
  process.env.KAFKA_TOPIC ?? "ledger.transfer-events.v1";

type TestPayload = {
  topic: string;
  partition: number;
  message: {
    value: Buffer | null;
    offset: string;
  };
};

let handleMessage:
  | ((payload: TestPayload) => Promise<void>)
  | undefined;

function createFakeConsumer() {
  handleMessage = undefined;

  return {
    connect: vi.fn().mockResolvedValue(undefined),

    subscribe: vi.fn().mockResolvedValue(undefined),

    run: vi.fn(async (config: {
      eachMessage?: (payload: never) => Promise<void>;
    }) => {
      handleMessage = config.eachMessage as unknown as typeof handleMessage;
    }),

    commitOffsets: vi.fn().mockResolvedValue(undefined),

    stop: vi.fn().mockResolvedValue(undefined),

    disconnect: vi.fn().mockResolvedValue(undefined),
  };
}

function createEvent(): AccountTransferEvent {
  const id = "123e4567-e89b-42d3-a456-426614174000";

  return {
    schemaVersion: 1,
    eventId: `${id}:DEBIT`,
    eventType: "ACCOUNT_DEBITED",
    transferId: id,
    accountId: "223e4567-e89b-42d3-a456-426614174000",
    amountPaise: "50000",
    occurredAt: "2026-11-26T07:10:01.241Z",
  };
}

async function deliverMessage(
  value: Buffer | null,
  offset = "7",
): Promise<void> {
  if (!handleMessage) {
    throw new Error("Kafka message handler was not registered");
  }

  await handleMessage({
    topic: TEST_TOPIC,
    partition: 1,
    message: {
      value,
      offset,
    },
  });
}

describe("AccountTransferConsumer", () => {
  beforeEach(() => {
    mocks.process.mockReset();
  });

  it("commits the Kafka offset only after successful database processing", async () => {
    const fake = createFakeConsumer();
    const order: string[] = [];

    mocks.process.mockImplementation(async () => {
      order.push("database-commit");
      return "processed";
    });

    fake.commitOffsets.mockImplementation(async () => {
      order.push("kafka-offset-commit");
    });

    const consumer = createAccountTransferConsumer(
      vi.fn(),
      fake as never,
    );

    await consumer.start();

    expect(fake.connect).toHaveBeenCalledOnce();
    expect(fake.subscribe).toHaveBeenCalledWith({
      topic:TEST_TOPIC,
    });

    await deliverMessage(Buffer.from(JSON.stringify(createEvent())));

    expect(mocks.process).toHaveBeenCalledOnce();

    expect(fake.commitOffsets).toHaveBeenCalledWith([
      {
        topic: TEST_TOPIC,
        partition: 1,
        offset: "8",
      },
    ]);

    expect(order).toEqual([
      "database-commit",
      "kafka-offset-commit",
    ]);
  });

  it("commits the offset for an already-processed duplicate", async () => {
    const fake = createFakeConsumer();

    mocks.process.mockResolvedValue("duplicate");

    const consumer = createAccountTransferConsumer(
      vi.fn(),
      fake as never,
    );

    await consumer.start();

    await deliverMessage(Buffer.from(JSON.stringify(createEvent())));

    expect(mocks.process).toHaveBeenCalledOnce();
    expect(fake.commitOffsets).toHaveBeenCalledOnce();
  });

  it("does not commit the offset when database processing fails", async () => {
    const fake = createFakeConsumer();

    mocks.process.mockRejectedValue(
      new Error("Simulated PostgreSQL failure"),
    );

    const consumer = createAccountTransferConsumer(
      vi.fn(),
      fake as never,
    );

    await consumer.start();

    await expect(
      deliverMessage(Buffer.from(JSON.stringify(createEvent()))),
    ).rejects.toThrow("Simulated PostgreSQL failure");

    expect(mocks.process).toHaveBeenCalledOnce();
    expect(fake.commitOffsets).not.toHaveBeenCalled();
  });

  it("does not commit the offset for an invalid Kafka message", async () => {
    const fake = createFakeConsumer();

    const consumer = createAccountTransferConsumer(
      vi.fn(),
      fake as never,
    );

    await consumer.start();

    await expect(
      deliverMessage(Buffer.from("{invalid-json")),
    ).rejects.toThrow("Invalid Kafka event");

    expect(mocks.process).not.toHaveBeenCalled();
    expect(fake.commitOffsets).not.toHaveBeenCalled();
  });

  it("does not commit the offset when the Kafka message has no value", async () => {
    const fake = createFakeConsumer();

    const consumer = createAccountTransferConsumer(
      vi.fn(),
      fake as never,
    );

    await consumer.start();

    await expect(deliverMessage(null)).rejects.toThrow(
      "Kafka message has no value",
    );

    expect(mocks.process).not.toHaveBeenCalled();
    expect(fake.commitOffsets).not.toHaveBeenCalled();
  });

  it("stops and disconnects the consumer during shutdown", async () => {
    const fake = createFakeConsumer();

    const consumer = createAccountTransferConsumer(
      vi.fn(),
      fake as never,
    );

    await consumer.start();
    await consumer.stop();

    expect(fake.stop).toHaveBeenCalledOnce();
    expect(fake.disconnect).toHaveBeenCalledOnce();
  });
});