import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "../../src/db/pool";
import { processAccountTransferEvent } from "../../src/services/processed-event.service";
import { handleAccountStatementEvent } from "../../src/services/account-statement.handler";
import type { AccountTransferEvent } from "../../src/services/kafka-outbox.transport";
import { adminPool } from "../helpers/admin-pool";
import { deleteLedgerEntriesForTests } from "../helpers/cleanup-ledger-entries";

describe("account statement processing", () => {
  let userId: string;
  let fromAccountId: string;
  let toAccountId: string;
  let transferId: string;
  let debitLedgerId: string;
  let creditLedgerId: string;
  let debitSequence: string;
  let creditSequence: string;
  let secondTransferId: string;
let secondDebitLedgerId: string;
let secondDebitSequence: string;
const fixtureAccountIds: string[] = [];
const fixtureUserIds: string[] = [];

  const consumerName = `statement-test-${randomUUID()}`;

  const createdEventIds: string[] = [];

  beforeAll(async () => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const user = await client.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [`Statement Test ${randomUUID()}`, `${randomUUID()}@test.local`, "test"],
    );

    userId = user.rows[0].id;

    const accounts = await client.query(
      `INSERT INTO accounts (user_id, balance_paise)
       VALUES ($1, 10000), ($1, 0)
       RETURNING id`,
      [userId],
    );

    fromAccountId = accounts.rows[0].id;
    toAccountId = accounts.rows[1].id;

    fixtureAccountIds.push(fromAccountId, toAccountId);
fixtureUserIds.push(userId);

    await client.query(
      `INSERT INTO account_opening_balances (account_id, amount_paise)
       VALUES ($1, 10000), ($2, 0)`,
      [fromAccountId, toAccountId],
    );

    const transfer = await client.query(
      `INSERT INTO transfers (
         from_account_id, to_account_id, amount_paise, status
       )
       VALUES ($1, $2, 2500, 'COMPLETED')
       RETURNING id`,
      [fromAccountId, toAccountId],
    );

    transferId = transfer.rows[0].id;

    const debit = await client.query(
      `INSERT INTO ledger_entries (
         transfer_id, account_id, entry_type, amount_paise
       )
       VALUES ($1, $2, 'DEBIT', 2500)
       RETURNING id, entry_sequence::text`,
      [transferId, fromAccountId],
    );

    debitLedgerId = debit.rows[0].id;
    debitSequence = debit.rows[0].entry_sequence;

    const credit = await client.query(
      `INSERT INTO ledger_entries (
         transfer_id, account_id, entry_type, amount_paise
       )
       VALUES ($1, $2, 'CREDIT', 2500)
       RETURNING id, entry_sequence::text`,
      [transferId, toAccountId],
    );

    creditLedgerId = credit.rows[0].id;
    creditSequence = credit.rows[0].entry_sequence;

        const secondTransfer = await client.query(
      `INSERT INTO transfers (
         from_account_id, to_account_id, amount_paise, status
       )
       VALUES ($1, $2, 1000, 'COMPLETED')
       RETURNING id`,
      [fromAccountId, toAccountId],
    );

    secondTransferId = secondTransfer.rows[0].id;

    const secondDebit = await client.query(
      `INSERT INTO ledger_entries (
         transfer_id, account_id, entry_type, amount_paise
       )
       VALUES ($1, $2, 'DEBIT', 1000)
       RETURNING id, entry_sequence::text`,
      [secondTransferId, fromAccountId],
    );

    secondDebitLedgerId = secondDebit.rows[0].id;
    secondDebitSequence = secondDebit.rows[0].entry_sequence;

    await client.query(
      `INSERT INTO ledger_entries (
         transfer_id, account_id, entry_type, amount_paise
       )
       VALUES ($1, $2, 'CREDIT', 1000)`,
      [secondTransferId, toAccountId],
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

afterAll(async () => {
  // Remove processed-event records created by this test.
  await adminPool.query(
    `DELETE FROM processed_events
     WHERE consumer_name = $1`,
    [consumerName],
  );

  // Remove statements, projections, and protected ledger entries.
  await deleteLedgerEntriesForTests(fixtureAccountIds);

  // Remove outbox records belonging to these test transfers, if any.
  await adminPool.query(
    `DELETE FROM outbox
     WHERE transfer_id IN (
       SELECT id FROM transfers
       WHERE from_account_id = ANY($1::uuid[])
          OR to_account_id = ANY($1::uuid[])
     )`,
    [fixtureAccountIds],
  );

  // Remove the remaining test fixtures in foreign-key order.
  await adminPool.query(
    `DELETE FROM transfers
     WHERE from_account_id = ANY($1::uuid[])
        OR to_account_id = ANY($1::uuid[])`,
    [fixtureAccountIds],
  );

  await adminPool.query(
    `DELETE FROM account_opening_balances
     WHERE account_id = ANY($1::uuid[])`,
    [fixtureAccountIds],
  );

  await adminPool.query(
    `DELETE FROM accounts
     WHERE id = ANY($1::uuid[])`,
    [fixtureAccountIds],
  );

  await adminPool.query(
    `DELETE FROM users
     WHERE id = ANY($1::uuid[])`,
    [fixtureUserIds],
  );
});

afterEach(async () => {
  await adminPool.query(
    `DELETE FROM account_statement_entries
     WHERE event_id = ANY($1::text[])`,
    [createdEventIds],
  );

  await adminPool.query(
    `DELETE FROM processed_events
     WHERE consumer_name = $1`,
    [consumerName],
  );

  createdEventIds.length = 0;
});

  const MAX_BIGINT = "9223372036854775807";

  async function createBoundaryScenario(
    receiverOpeningBalance: string,
    transferAmount: string,
  ) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const user = await client.query(
        `INSERT INTO users (name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [
          `Boundary Test ${randomUUID()}`,
          `${randomUUID()}@test.local`,
          "test",
        ],
      );

      const boundaryUserId = user.rows[0].id;

      const accounts = await client.query(
        `INSERT INTO accounts (user_id, balance_paise)
         VALUES ($1, 0), ($1, $2::bigint)
         RETURNING id`,
        [boundaryUserId, receiverOpeningBalance],
      );

      const senderId = accounts.rows[0].id;
      const receiverId = accounts.rows[1].id;

      await client.query(
        `INSERT INTO account_opening_balances
           (account_id, amount_paise)
         VALUES ($1, $2::bigint), ($3, $4::bigint)`,
        [
          senderId,
          transferAmount,
          receiverId,
          receiverOpeningBalance,
        ],
      );

      const transfer = await client.query(
        `INSERT INTO transfers (
           from_account_id,
           to_account_id,
           amount_paise,
           status
         )
         VALUES ($1, $2, $3::bigint, 'COMPLETED')
         RETURNING id`,
        [senderId, receiverId, transferAmount],
      );

      const boundaryTransferId = transfer.rows[0].id;

      await client.query(
        `INSERT INTO ledger_entries (
           transfer_id, account_id, entry_type, amount_paise
         )
         VALUES
           ($1, $2, 'DEBIT', $3::bigint),
           ($1, $4, 'CREDIT', $3::bigint)`,
        [
          boundaryTransferId,
          senderId,
          transferAmount,
          receiverId,
        ],
      );

      await client.query("COMMIT");

      fixtureAccountIds.push(senderId, receiverId);
fixtureUserIds.push(boundaryUserId);

      return {
        senderId,
        receiverId,
        transferId: boundaryTransferId,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  function makeEvent(
    eventType: AccountTransferEvent["eventType"],
    accountId: string,
    suffix: "DEBIT" | "CREDIT",
    eventTransferId: string = transferId,
    amountPaise: string = "2500",
  ): AccountTransferEvent {
    const eventId = `test-${randomUUID()}:${suffix}`;
    createdEventIds.push(eventId);

    return {
      schemaVersion: 1,
      eventId,
      eventType,
      transferId: eventTransferId,
      accountId,
      amountPaise,
      occurredAt: new Date().toISOString(),
    };
  }

  it("creates a debit statement entry", async () => {
    const event = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
    );

    await processAccountTransferEvent(
      consumerName,
      event,
      handleAccountStatementEvent,
    );

    const result = await pool.query(
      `SELECT
         account_id,
         event_id,
         ledger_entry_id,
         transfer_id,
         entry_type,
         amount_paise::text,
         entry_sequence::text
       FROM account_statement_entries
       WHERE event_id = $1`,
      [event.eventId],
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      account_id: fromAccountId,
      event_id: event.eventId,
      ledger_entry_id: debitLedgerId,
      transfer_id: transferId,
      entry_type: "DEBIT",
      amount_paise: "2500",
      entry_sequence: debitSequence,
    });

        const projection = await pool.query(
      `SELECT balance_paise::text, last_entry_sequence::text
       FROM account_balance_projections
       WHERE account_id = $1`,
      [fromAccountId],
    );

    expect(projection.rows).toHaveLength(1);
    expect(projection.rows[0]).toMatchObject({
  balance_paise: "6500",
  last_entry_sequence: secondDebitSequence,
});
  });

  it("creates a credit statement entry", async () => {
    const event = makeEvent(
      "ACCOUNT_CREDITED",
      toAccountId,
      "CREDIT",
    );

    await processAccountTransferEvent(
      consumerName,
      event,
      handleAccountStatementEvent,
    );

    const result = await pool.query(
      `SELECT
         account_id,
         ledger_entry_id,
         entry_type,
         amount_paise::text,
         entry_sequence::text
       FROM account_statement_entries
       WHERE event_id = $1`,
      [event.eventId],
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      account_id: toAccountId,
      ledger_entry_id: creditLedgerId,
      entry_type: "CREDIT",
      amount_paise: "2500",
      entry_sequence: creditSequence,
    });

        const projection = await pool.query(
      `SELECT balance_paise::text, last_entry_sequence::text
       FROM account_balance_projections
       WHERE account_id = $1`,
      [toAccountId],
    );

    expect(projection.rows).toHaveLength(1);
   expect(projection.rows[0]).toMatchObject({
  balance_paise: "3500",
});
  });

  it("does not create a second statement row for duplicate delivery", async () => {
    const event = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
    );

    const first = await processAccountTransferEvent(
      consumerName,
      event,
      handleAccountStatementEvent,
    );

    const second = await processAccountTransferEvent(
      consumerName,
      event,
      handleAccountStatementEvent,
    );

    const count = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM account_statement_entries
       WHERE event_id = $1`,
      [event.eventId],
    );

    expect(first).toBe("processed");
    expect(second).toBe("duplicate");
    expect(count.rows[0].count).toBe(1);
  });

  it("rolls back processing when the event amount disagrees with the ledger", async () => {
    const event = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
    );

    event.amountPaise = "9999";

    await expect(
      processAccountTransferEvent(
        consumerName,
        event,
        handleAccountStatementEvent,
      ),
    ).rejects.toThrow("Event amount does not match ledger entry");

    const processed = await pool.query(
      `SELECT 1 FROM processed_events
       WHERE consumer_name = $1 AND event_id = $2`,
      [consumerName, event.eventId],
    );

    const statement = await pool.query(
      `SELECT 1 FROM account_statement_entries
       WHERE event_id = $1`,
      [event.eventId],
    );

    expect(processed.rows).toHaveLength(0);
    expect(statement.rows).toHaveLength(0);
  });

    it("maintains the correct balance when events arrive out of order", async () => {
    const earlierEvent = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
    );

    const laterEvent = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
      secondTransferId,
      "1000",
    );

    // Process the later ledger entry first.
    await processAccountTransferEvent(
      consumerName,
      laterEvent,
      handleAccountStatementEvent,
    );

    // Then process the earlier ledger entry.
    await processAccountTransferEvent(
      consumerName,
      earlierEvent,
      handleAccountStatementEvent,
    );

    const statements = await pool.query(
      `SELECT
         ledger_entry_id,
         entry_sequence::text,
         running_balance_paise::text
       FROM account_statement_entries
       WHERE event_id = ANY($1::text[])
       ORDER BY entry_sequence`,
      [[earlierEvent.eventId, laterEvent.eventId]],
    );

    expect(statements.rows).toHaveLength(2);

    expect(statements.rows[0]).toMatchObject({
      ledger_entry_id: debitLedgerId,
      entry_sequence: debitSequence,
      running_balance_paise: "7500",
    });

    expect(statements.rows[1]).toMatchObject({
      ledger_entry_id: secondDebitLedgerId,
      entry_sequence: secondDebitSequence,
      running_balance_paise: "6500",
    });

    const projection = await pool.query(
      `SELECT balance_paise::text, last_entry_sequence::text
       FROM account_balance_projections
       WHERE account_id = $1`,
      [fromAccountId],
    );

    expect(projection.rows[0]).toMatchObject({
      balance_paise: "6500",
      last_entry_sequence: secondDebitSequence,
    });
  });

    it("preserves the correct balance when two events process concurrently", async () => {
    const firstEvent = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
    );

    const secondEvent = makeEvent(
      "ACCOUNT_DEBITED",
      fromAccountId,
      "DEBIT",
      secondTransferId,
      "1000",
    );

    const results = await Promise.all([
      processAccountTransferEvent(
        consumerName,
        firstEvent,
        handleAccountStatementEvent,
      ),
      processAccountTransferEvent(
        consumerName,
        secondEvent,
        handleAccountStatementEvent,
      ),
    ]);

    expect(results).toEqual(["processed", "processed"]);

    const projection = await pool.query(
      `SELECT balance_paise::text, last_entry_sequence::text
       FROM account_balance_projections
       WHERE account_id = $1`,
      [fromAccountId],
    );

    expect(projection.rows).toHaveLength(1);

    expect(projection.rows[0]).toMatchObject({
      balance_paise: "6500",
      last_entry_sequence: secondDebitSequence,
    });

    const statementCount = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM account_statement_entries
       WHERE event_id = ANY($1::text[])`,
      [[firstEvent.eventId, secondEvent.eventId]],
    );

    expect(statementCount.rows[0].count).toBe(2);
  });

    it("preserves exact BIGINT precision at the maximum supported balance", async () => {
    const scenario = await createBoundaryScenario(
      "9223372036854775806",
      "1",
    );

    const event = makeEvent(
      "ACCOUNT_CREDITED",
      scenario.receiverId,
      "CREDIT",
      scenario.transferId,
      "1",
    );

    await processAccountTransferEvent(
      consumerName,
      event,
      handleAccountStatementEvent,
    );

    const result = await pool.query(
      `SELECT
         balance_paise::text,
         last_entry_sequence::text
       FROM account_balance_projections
       WHERE account_id = $1`,
      [scenario.receiverId],
    );

    expect(result.rows).toHaveLength(1);

    expect(result.rows[0].balance_paise).toBe(MAX_BIGINT);

    const statement = await pool.query(
      `SELECT running_balance_paise::text
       FROM account_statement_entries
       WHERE event_id = $1`,
      [event.eventId],
    );

    expect(statement.rows[0].running_balance_paise).toBe(MAX_BIGINT);
  });

  it("rolls back event processing when the projected balance exceeds BIGINT", async () => {
    const scenario = await createBoundaryScenario(
      MAX_BIGINT,
      "1",
    );

    const event = makeEvent(
      "ACCOUNT_CREDITED",
      scenario.receiverId,
      "CREDIT",
      scenario.transferId,
      "1",
    );

    await expect(
      processAccountTransferEvent(
        consumerName,
        event,
        handleAccountStatementEvent,
      ),
    ).rejects.toThrow();

    const processed = await pool.query(
      `SELECT 1
       FROM processed_events
       WHERE consumer_name = $1 AND event_id = $2`,
      [consumerName, event.eventId],
    );

    const statement = await pool.query(
      `SELECT 1
       FROM account_statement_entries
       WHERE event_id = $1`,
      [event.eventId],
    );

    const projection = await pool.query(
      `SELECT 1
       FROM account_balance_projections
       WHERE account_id = $1`,
      [scenario.receiverId],
    );

    expect(processed.rows).toHaveLength(0);
    expect(statement.rows).toHaveLength(0);
    expect(projection.rows).toHaveLength(0);
  });
});
