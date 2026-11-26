import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import type { AccountTransferEvent } from "./kafka-outbox.transport";

export type EventProcessingResult = "processed" | "duplicate";

export type AccountTransferEventHandler = (
  client: PoolClient,
  event: AccountTransferEvent,
) => Promise<void>;

export async function processAccountTransferEvent(
  consumerName: string,
  event: AccountTransferEvent,
  handler: AccountTransferEventHandler,
): Promise<EventProcessingResult> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      `INSERT INTO processed_events
         (consumer_name, event_id, event_type)
       VALUES ($1, $2, $3)
       ON CONFLICT (consumer_name, event_id) DO NOTHING
       RETURNING event_id`,
      [consumerName, event.eventId, event.eventType],
    );

    // The event was already committed by this consumer.
    if (result.rows.length === 0) {
      await client.query("COMMIT");
      return "duplicate";
    }

    // The handler must use this exact transaction client.
    await handler(client, event);

    await client.query("COMMIT");

    return "processed";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}