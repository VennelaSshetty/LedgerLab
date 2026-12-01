import { verifierPool } from "../../db/verifier-pool";

type CheckStatus = "PASS" | "FAIL" | "NOT VERIFIED";

interface I4Result {
  invariant: "I4";
  name: string;
  status: CheckStatus;
  message: string;
  invalidRecordCount?: string;
}

interface InvalidRecordRow {
  idempotency_record_id: string;
  transfer_id: string;
  reason: string;
}

export async function verifyI4ExactlyOnce(): Promise<I4Result> {
  try {
    const result = await verifierPool.query<InvalidRecordRow>(
      `
      SELECT
        ik.id::text AS idempotency_record_id,
        ik.transfer_id::text AS transfer_id,

        CASE
          WHEN t.id IS NULL
            THEN 'Referenced transfer does not exist'

          WHEN t.status <> 'COMPLETED'
            THEN 'Idempotency record references a non-completed transfer'

          WHEN COUNT(le.id) <> 2
            THEN 'Transfer does not have exactly two ledger entries'

          WHEN COUNT(le.id) FILTER (
            WHERE le.entry_type = 'DEBIT'
          ) <> 1
            THEN 'Transfer does not have exactly one debit'

          WHEN COUNT(le.id) FILTER (
            WHERE le.entry_type = 'CREDIT'
          ) <> 1
            THEN 'Transfer does not have exactly one credit'

          WHEN COUNT(le.id) FILTER (
            WHERE le.amount_paise <> t.amount_paise
          ) > 0
            THEN 'Ledger amount differs from transfer amount'

          WHEN COUNT(le.id) FILTER (
            WHERE
              (le.entry_type = 'DEBIT'
                AND le.account_id <> t.from_account_id)
              OR
              (le.entry_type = 'CREDIT'
                AND le.account_id <> t.to_account_id)
          ) > 0
            THEN 'Ledger entry references an incorrect account'

          ELSE NULL
        END AS reason

      FROM idempotency_keys ik

      LEFT JOIN transfers t
        ON t.id = ik.transfer_id

      LEFT JOIN ledger_entries le
        ON le.transfer_id = t.id

      GROUP BY
        ik.id,
        ik.transfer_id,
        t.id,
        t.status,
        t.amount_paise,
        t.from_account_id,
        t.to_account_id

      HAVING
        t.id IS NULL
        OR t.status <> 'COMPLETED'
        OR COUNT(le.id) <> 2
        OR COUNT(le.id) FILTER (
          WHERE le.entry_type = 'DEBIT'
        ) <> 1
        OR COUNT(le.id) FILTER (
          WHERE le.entry_type = 'CREDIT'
        ) <> 1
        OR COUNT(le.id) FILTER (
          WHERE le.amount_paise <> t.amount_paise
        ) > 0
        OR COUNT(le.id) FILTER (
          WHERE
            (le.entry_type = 'DEBIT'
              AND le.account_id <> t.from_account_id)
            OR
            (le.entry_type = 'CREDIT'
              AND le.account_id <> t.to_account_id)
        ) > 0;
      `,
    );

    if (result.rows.length > 0) {
      return {
        invariant: "I4",
        name: "Exactly-once financial effect",
        status: "FAIL",
        message: result.rows
          .map((row) => `${row.transfer_id}: ${row.reason}`)
          .join("; "),
        invalidRecordCount: String(result.rows.length),
      };
    }

    return {
      invariant: "I4",
      name: "Exactly-once financial effect",
      status: "PASS",
      message:
        "Every persisted idempotency record references one completed transfer with exactly one matching debit and credit.",
      invalidRecordCount: "0",
    };
  } catch (error) {
    return {
      invariant: "I4",
      name: "Exactly-once financial effect",
      status: "NOT VERIFIED",
      message:
        error instanceof Error
          ? `Could not execute verification: ${error.message}`
          : "Could not execute verification due to an unknown error.",
    };
  }
}