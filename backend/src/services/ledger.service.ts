
import { pool } from "../db/pool";

export async function getAllLedgerEntries() {
  const result = await pool.query(
    `SELECT
       id,
       transfer_id,
       account_id,
       entry_type,
       amount_paise::text AS amount_paise,
       created_at,
       entry_sequence::text AS entry_sequence
     FROM ledger_entries
     ORDER BY entry_sequence DESC`
  );

  return result.rows;
}
