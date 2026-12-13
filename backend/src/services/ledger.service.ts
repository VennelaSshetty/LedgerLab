
import { pool } from "../db/pool";

export async function getLedgerEntries(options: {
  limit: number;
  offset: number;
  search: string;
}) {
  const { limit, offset, search } = options;

  const result = await pool.query(
    `WITH filtered AS MATERIALIZED (
       SELECT
         id,
         transfer_id,
         account_id,
         entry_type,
         amount_paise::text AS amount_paise,
         created_at,
         entry_sequence::text AS entry_sequence,
         ledger_entries.entry_sequence AS sort_sequence
       FROM ledger_entries
       WHERE $1 = ''
          OR transfer_id::text ILIKE '%' || $1 || '%'
     ),
     stats AS (
       SELECT
         COUNT(*)::int AS count,
         COUNT(DISTINCT transfer_id)::int AS transfer_count,
         COUNT(*) FILTER (WHERE entry_type = 'DEBIT')::int AS debit_count,
         COUNT(*) FILTER (WHERE entry_type = 'CREDIT')::int AS credit_count,
         COALESCE(SUM(amount_paise::numeric)
           FILTER (WHERE entry_type = 'DEBIT'), 0)::text AS debit_total_paise,
         COALESCE(SUM(amount_paise::numeric)
           FILTER (WHERE entry_type = 'CREDIT'), 0)::text AS credit_total_paise
       FROM filtered
     ),
     page AS (
       SELECT *
       FROM filtered
       ORDER BY sort_sequence DESC
       LIMIT $2 OFFSET $3
     )
     SELECT
       stats.*,
       COALESCE(
         (SELECT json_agg(
           json_build_object(
             'id', id,
             'transfer_id', transfer_id,
             'account_id', account_id,
             'entry_type', entry_type,
             'amount_paise', amount_paise,
             'created_at', created_at,
             'entry_sequence', entry_sequence
           ) ORDER BY sort_sequence DESC
         ) FROM page),
         '[]'::json
       ) AS entries
     FROM stats`,
    [search, limit, offset]
  );

  return result.rows[0];
}
