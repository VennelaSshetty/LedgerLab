import { randomUUID } from "node:crypto";
import { pool } from "./src/db/pool";

const suffix = randomUUID();
const consumerA = `group-b-check-a-${suffix}`;
const consumerB = `group-b-check-b-${suffix}`;
const eventId = `${suffix}:DEBIT`;

async function main(): Promise<void> {
  try {
    // 1. First insert must succeed.
    const first = await pool.query(
      `INSERT INTO processed_events
         (consumer_name, event_id, event_type)
       VALUES ($1, $2, $3)
       RETURNING event_id`,
      [consumerA, eventId, "ACCOUNT_DEBITED"]
    );

    console.log("First insert:", first.rowCount);

    // 2. Duplicate for the same consumer must be ignored.
    const duplicate = await pool.query(
      `INSERT INTO processed_events
         (consumer_name, event_id, event_type)
       VALUES ($1, $2, $3)
       ON CONFLICT (consumer_name, event_id) DO NOTHING
       RETURNING event_id`,
      [consumerA, eventId, "ACCOUNT_DEBITED"]
    );

    console.log("Duplicate insert:", duplicate.rowCount);

    // 3. A different consumer must be allowed to process the same event.
    const otherConsumer = await pool.query(
      `INSERT INTO processed_events
         (consumer_name, event_id, event_type)
       VALUES ($1, $2, $3)
       RETURNING event_id`,
      [consumerB, eventId, "ACCOUNT_DEBITED"]
    );

    console.log("Different consumer insert:", otherConsumer.rowCount);

    // 4. Read after committed inserts to verify persistence.
    const persisted = await pool.query(
      `SELECT consumer_name, event_id, event_type, processed_at
       FROM processed_events
       WHERE event_id = $1
       ORDER BY consumer_name`,
      [eventId]
    );

    console.log("Persisted rows:", persisted.rows.length);
    console.table(persisted.rows);

    if (
      first.rowCount !== 1 ||
      duplicate.rowCount !== 0 ||
      otherConsumer.rowCount !== 1 ||
      persisted.rows.length !== 2
    ) {
      throw new Error("Group B verification failed");
    }

    console.log("Group B verification PASSED");
  } finally {
   await pool.end();
  }
}

main().catch((error) => {
  console.error("Group B verification FAILED:", error);
  process.exitCode = 1;
});