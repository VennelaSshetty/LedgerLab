import { adminPool } from "./admin-pool";

export async function deleteLedgerEntriesForTests(
  accountIds: string[],
): Promise<void> {
  const client = await adminPool.connect();

  try {
    await client.query("BEGIN");

    // Remove dependent statement rows before deleting ledger entries.
    await client.query(
      `DELETE FROM public.account_statement_entries
       WHERE account_id = ANY($1::uuid[])`,
      [accountIds],
    );

    // Remove running-balance projections for these test accounts.
    await client.query(
      `DELETE FROM public.account_balance_projections
       WHERE account_id = ANY($1::uuid[])`,
      [accountIds],
    );

    // Temporarily disable user-defined ledger protection triggers.
    await client.query(
      "ALTER TABLE public.ledger_entries DISABLE TRIGGER USER",
    );

    await client.query(
      `DELETE FROM public.ledger_entries
       WHERE account_id = ANY($1::uuid[])`,
      [accountIds],
    );

    // Restore protections before committing.
    await client.query(
      "ALTER TABLE public.ledger_entries ENABLE TRIGGER USER",
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}