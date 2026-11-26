
import { pool } from "../db/pool";
import type { PoolClient } from "pg";
import { getLedgerDerivedBalances } from "./ledger-balance.service";
import type { LedgerDerivedBalance } from "./ledger-balance.service";

export interface CachedAccountBalance {
  accountId: string;
  cachedBalancePaise: string;
}

export interface AccountProjectionBalance {
  accountId: string;
  projectionBalancePaise: string;
  lastEntrySequence: string;
}

export interface ReconciliationSnapshot {
  ledgerBalances: LedgerDerivedBalance[];
  cachedBalances: CachedAccountBalance[];
  projectionBalances: AccountProjectionBalance[];
}

export async function getReconciliationSnapshot():
Promise<ReconciliationSnapshot> {
  const client: PoolClient = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query(
      "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    transactionStarted = true;

    // Dataset 1: independently calculated from opening balances + ledger.
    const ledgerBalances = await getLedgerDerivedBalances(client);

    // Dataset 2: current cached account balances.
    const cachedResult = await client.query<CachedAccountBalance>(
      `
      SELECT
        id::text AS "accountId",
        balance_paise::text AS "cachedBalancePaise"
      FROM accounts
      ORDER BY id ASC
      `,
    );

    // Dataset 3: event-driven account balance projections.
    const projectionResult =
      await client.query<AccountProjectionBalance>(
        `
        SELECT
          account_id::text AS "accountId",
          balance_paise::text AS "projectionBalancePaise",
          last_entry_sequence::text AS "lastEntrySequence"
        FROM account_balance_projections
        ORDER BY account_id ASC
        `,
      );

    await client.query("COMMIT");
    transactionStarted = false;

    return {
      ledgerBalances,
      cachedBalances: cachedResult.rows,
      projectionBalances: projectionResult.rows,
    };
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
    }
    throw error;
  } finally {
    client.release();
  }
}
