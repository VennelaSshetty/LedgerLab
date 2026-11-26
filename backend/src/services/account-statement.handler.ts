import type { PoolClient } from "pg";
import type { AccountTransferEvent } from "./kafka-outbox.transport";
import type { AccountTransferEventHandler } from "./processed-event.service";

const MAX_BIGINT = 9_223_372_036_854_775_807n;

export const handleAccountStatementEvent: AccountTransferEventHandler =
  async (
    client: PoolClient,
    event: AccountTransferEvent,
  ): Promise<void> => {
    const entryType =
      event.eventType === "ACCOUNT_DEBITED" ? "DEBIT" : "CREDIT";

    const ledgerResult = await client.query(
      `
      SELECT
        id,
        transfer_id,
        account_id,
        entry_type,
        amount_paise::text AS amount_paise,
        entry_sequence::text AS entry_sequence
      FROM ledger_entries
      WHERE transfer_id = $1
        AND account_id = $2
        AND entry_type = $3
      `,
      [event.transferId, event.accountId, entryType],
    );

    if (ledgerResult.rowCount !== 1) {
      throw new Error(
        `Matching ledger entry not found for event ${event.eventId}`,
      );
    }

    const ledgerEntry = ledgerResult.rows[0];

    if (ledgerEntry.amount_paise !== event.amountPaise) {
      throw new Error(
        `Event amount does not match ledger entry: ${event.eventId}`,
      );
    }

    // Calculate this transaction's balance from the authoritative ledger.
    const balanceResult = await client.query(
      `
      SELECT
        (
          opening.amount_paise::numeric
          + COALESCE(
              SUM(
                CASE
                  WHEN ledger.entry_type = 'CREDIT'
                    THEN ledger.amount_paise::numeric
                  WHEN ledger.entry_type = 'DEBIT'
                    THEN -ledger.amount_paise::numeric
                END
              ),
              0
            )
        )::text AS running_balance_paise
      FROM account_opening_balances AS opening
      LEFT JOIN ledger_entries AS ledger
        ON ledger.account_id = opening.account_id
        AND ledger.entry_sequence <= $2::bigint
      WHERE opening.account_id = $1
      GROUP BY opening.amount_paise
      `,
      [event.accountId, ledgerEntry.entry_sequence],
    );

    if (balanceResult.rowCount !== 1) {
      throw new Error(
        `Opening balance not found for account ${event.accountId}`,
      );
    }

    const runningBalance = BigInt(
      balanceResult.rows[0].running_balance_paise,
    );

    if (runningBalance < 0n) {
      throw new Error(
        `Negative running balance for account ${event.accountId}`,
      );
    }

    if (runningBalance > MAX_BIGINT) {
      throw new Error(
        `Running balance exceeds BIGINT limit for account ${event.accountId}`,
      );
    }

    await client.query(
      `
      INSERT INTO account_statement_entries (
        account_id,
        event_id,
        ledger_entry_id,
        transfer_id,
        entry_type,
        amount_paise,
        entry_sequence,
        occurred_at,
        running_balance_paise
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
      [
        event.accountId,
        event.eventId,
        ledgerEntry.id,
        event.transferId,
        entryType,
        event.amountPaise,
        ledgerEntry.entry_sequence,
        event.occurredAt,
        runningBalance.toString(),
      ],
    );

        // Initialize the projection from the immutable opening balance.
    await client.query(
      `
      INSERT INTO account_balance_projections (
        account_id,
        balance_paise,
        last_entry_sequence
      )
      SELECT account_id, amount_paise, 0
      FROM account_opening_balances
      WHERE account_id = $1
      ON CONFLICT (account_id) DO NOTHING
      `,
      [event.accountId],
    );

    // Serialize concurrent projection updates for this account.
    await client.query(
      `
      SELECT account_id
      FROM account_balance_projections
      WHERE account_id = $1
      FOR UPDATE
      `,
      [event.accountId],
    );

    // Recalculate from the complete committed ledger, not the incoming event.
    const projectionResult = await client.query(
      `
      SELECT
        (
          opening.amount_paise::numeric
          + COALESCE(
              SUM(
                CASE
                  WHEN ledger.entry_type = 'CREDIT'
                    THEN ledger.amount_paise::numeric
                  WHEN ledger.entry_type = 'DEBIT'
                    THEN -ledger.amount_paise::numeric
                END
              ),
              0
            )
        )::text AS balance_paise,
        COALESCE(MAX(ledger.entry_sequence), 0)::text
          AS last_entry_sequence
      FROM account_opening_balances AS opening
      LEFT JOIN ledger_entries AS ledger
        ON ledger.account_id = opening.account_id
      WHERE opening.account_id = $1
      GROUP BY opening.amount_paise
      `,
      [event.accountId],
    );

    if (projectionResult.rowCount !== 1) {
      throw new Error(
        `Unable to calculate projection for account ${event.accountId}`,
      );
    }

    const projectedBalance = BigInt(
      projectionResult.rows[0].balance_paise,
    );

    if (projectedBalance < 0n) {
      throw new Error(
        `Negative projected balance for account ${event.accountId}`,
      );
    }

    if (projectedBalance > MAX_BIGINT) {
      throw new Error(
        `Projected balance exceeds BIGINT limit for account ${event.accountId}`,
      );
    }

    await client.query(
      `
      UPDATE account_balance_projections
      SET
        balance_paise = $2,
        last_entry_sequence = $3,
        updated_at = NOW()
      WHERE account_id = $1
      `,
      [
        event.accountId,
        projectedBalance.toString(),
        projectionResult.rows[0].last_entry_sequence,
      ],
    );
  };