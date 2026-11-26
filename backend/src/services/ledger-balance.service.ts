
import type { PoolClient } from "pg";

export interface LedgerDerivedBalance {
  accountId: string;
  openingBalancePaise: string | null;
  netLedgerChangePaise: string;
  expectedBalancePaise: string | null;
  ledgerEntryCount: string;
  latestEntrySequence: string;
}

/**
 * Independently calculates each account's balance using:
 * opening balance + credits - debits.
 *
 * Does not read cached balances or account projections.
 * Monetary calculations are performed by PostgreSQL NUMERIC
 * and returned as decimal strings to preserve precision.
 */
export async function getLedgerDerivedBalances(
  client: PoolClient,
): Promise<LedgerDerivedBalance[]> {
  const result = await client.query<LedgerDerivedBalance>(
    `
    SELECT
      a.id::text AS "accountId",

      ob.amount_paise::text AS "openingBalancePaise",

      COALESCE(
        SUM(
          CASE
            WHEN le.entry_type = 'CREDIT'
              THEN le.amount_paise::numeric
            WHEN le.entry_type = 'DEBIT'
              THEN -le.amount_paise::numeric
          END
        ),
        0
      )::text AS "netLedgerChangePaise",

      CASE
        WHEN ob.account_id IS NULL THEN NULL
        ELSE (
          ob.amount_paise::numeric
          + COALESCE(
              SUM(
                CASE
                  WHEN le.entry_type = 'CREDIT'
                    THEN le.amount_paise::numeric
                  WHEN le.entry_type = 'DEBIT'
                    THEN -le.amount_paise::numeric
                END
              ),
              0
            )
        )::text
      END AS "expectedBalancePaise",

      COUNT(le.id)::text AS "ledgerEntryCount",

      COALESCE(MAX(le.entry_sequence), 0)::text
        AS "latestEntrySequence"

    FROM accounts AS a

    LEFT JOIN account_opening_balances AS ob
      ON ob.account_id = a.id

    LEFT JOIN ledger_entries AS le
      ON le.account_id = a.id

    GROUP BY
      a.id,
      ob.account_id,
      ob.amount_paise

    ORDER BY a.id ASC
    `,
  );

  return result.rows;
}
