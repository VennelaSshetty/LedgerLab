ALTER TABLE account_statement_entries
ADD COLUMN running_balance_paise BIGINT;

-- Backfill existing statement rows from the authoritative ledger.
UPDATE account_statement_entries AS statement
SET running_balance_paise = calculated.balance
FROM (
    SELECT
        s.id,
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
        )::bigint AS balance
    FROM account_statement_entries AS s
    JOIN account_opening_balances AS opening
        ON opening.account_id = s.account_id
    LEFT JOIN ledger_entries AS ledger
        ON ledger.account_id = s.account_id
        AND ledger.entry_sequence <= s.entry_sequence
    GROUP BY s.id, opening.amount_paise
) AS calculated
WHERE statement.id = calculated.id;

ALTER TABLE account_statement_entries
ALTER COLUMN running_balance_paise SET NOT NULL;

ALTER TABLE account_statement_entries
ADD CONSTRAINT statement_running_balance_nonnegative
CHECK (running_balance_paise >= 0);