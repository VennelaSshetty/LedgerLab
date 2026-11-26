
import { KafkaJS } from "@confluentinc/kafka-javascript";
import type {
  OutboxEvent,
  OutboxTransport,
} from "./outbox-publisher.service";

export interface AccountTransferEvent {
  schemaVersion: 1;
  eventId: string;
  eventType: "ACCOUNT_DEBITED" | "ACCOUNT_CREDITED";
  transferId: string;
  accountId: string;
  amountPaise: string;
  occurredAt: string;
}

interface TransferPayload {
  transferId: string;
  fromAccountId: string;
  toAccountId: string;
  amountPaise: string;
  occurredAt: string;
}

interface KafkaProducer {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(record: {
    topic: string;
    messages: {
      key: string;
      value: string;
    }[];
  }): Promise<unknown>;
}

function parseTransferPayload(payload: unknown): TransferPayload {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("Invalid outbox payload: expected an object");
  }

  const data = payload as Record<string, unknown>;

  const {
    transferId,
    fromAccountId,
    toAccountId,
    amountPaise,
    occurredAt,
  } = data;

  if (
    typeof transferId !== "string" ||
    typeof fromAccountId !== "string" ||
    typeof toAccountId !== "string" ||
    typeof amountPaise !== "string" ||
    typeof occurredAt !== "string"
  ) {
    throw new Error("Invalid outbox payload: missing or invalid fields");
  }

  if (
    !transferId ||
    !fromAccountId ||
    !toAccountId ||
    fromAccountId === toAccountId
  ) {
    throw new Error("Invalid outbox payload: invalid transfer accounts");
  }

  if (!/^[1-9]\d*$/.test(amountPaise)) {
    throw new Error("Invalid outbox payload: amountPaise must be a positive integer string");
  }

  if (
    !Number.isFinite(Date.parse(occurredAt)) ||
    new Date(occurredAt).toISOString() !== occurredAt
  ) {
    throw new Error("Invalid outbox payload: occurredAt must be an ISO timestamp");
  }

  return {
    transferId,
    fromAccountId,
    toAccountId,
    amountPaise,
    occurredAt,
  };
}

export class KafkaOutboxTransport implements OutboxTransport {
  private readonly producer: KafkaProducer;
  private readonly topic: string;
  private connected = false;

  constructor(producer?: KafkaProducer) {
    const brokers = (
      process.env.KAFKA_BROKERS ?? "127.0.0.1:9092"
    )
      .split(",")
      .map((broker) => broker.trim())
      .filter(Boolean);

    if (brokers.length === 0) {
      throw new Error("KAFKA_BROKERS must contain at least one broker");
    }

    this.topic =
      process.env.KAFKA_TOPIC ?? "ledger.transfer-events.v1";

      const kafka = new KafkaJS.Kafka({
  kafkaJS: {
    clientId: "ledgerlab-outbox-publisher",
    brokers,
  },
});

   this.producer =
  producer ??
  kafka.producer<string, string>({
    kafkaJS: {
      idempotent: true,
      maxInFlightRequests: 5,
      acks: -1,
      allowAutoTopicCreation: false,
    },
  });
  }

  async connect(): Promise<void> {
    if (this.connected) {
      return;
    }

    await this.producer.connect();
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    if (!this.connected) {
      return;
    }

    try {
      await this.producer.disconnect();
    } finally {
      this.connected = false;
    }
  }

  async publish(event: OutboxEvent): Promise<void> {
    if (!this.connected) {
      throw new Error("Kafka producer is not connected");
    }

    if (event.event_type !== "TRANSFER_COMPLETED") {
      throw new Error(
        `Unsupported outbox event type: ${event.event_type}`,
      );
    }

    const payload = parseTransferPayload(event.payload);

    if (payload.transferId !== event.transfer_id) {
      throw new Error("Outbox transfer ID does not match its payload");
    }

    const debitEvent: AccountTransferEvent = {
      schemaVersion: 1,
      eventId: `${event.id}:DEBIT`,
      eventType: "ACCOUNT_DEBITED",
      transferId: payload.transferId,
      accountId: payload.fromAccountId,
      amountPaise: payload.amountPaise,
      occurredAt: payload.occurredAt,
    };

    const creditEvent: AccountTransferEvent = {
      schemaVersion: 1,
      eventId: `${event.id}:CREDIT`,
      eventType: "ACCOUNT_CREDITED",
      transferId: payload.transferId,
      accountId: payload.toAccountId,
      amountPaise: payload.amountPaise,
      occurredAt: payload.occurredAt,
    };

    // Send debit first. If credit fails, throw so the outbox
    // publisher retries the entire outbox event.
    await this.producer.send({
      topic: this.topic,
      messages: [
        {
          key: debitEvent.accountId,
          value: JSON.stringify(debitEvent),
        },
      ],
    });

    await this.producer.send({
      topic: this.topic,
      messages: [
        {
          key: creditEvent.accountId,
          value: JSON.stringify(creditEvent),
        },
      ],
    });
  }
}
