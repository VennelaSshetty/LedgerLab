
-- Grant read-only access to the verifier.
GRANT SELECT ON ALL TABLES IN SCHEMA public
TO ledgerlab_verifier;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
TO ledgerlab_verifier;


-- Grant restricted application permissions.
GRANT SELECT, INSERT, UPDATE ON users
TO ledgerlab_app;

GRANT SELECT, INSERT, UPDATE ON accounts
TO ledgerlab_app;

GRANT SELECT, INSERT, UPDATE ON transfers
TO ledgerlab_app;

GRANT SELECT, INSERT ON ledger_entries
TO ledgerlab_app;

GRANT SELECT, INSERT ON idempotency_keys
TO ledgerlab_app;

GRANT SELECT, INSERT, UPDATE ON outbox
TO ledgerlab_app;

GRANT SELECT, INSERT ON account_opening_balances
TO ledgerlab_app;

GRANT SELECT, INSERT ON processed_events
TO ledgerlab_app;

GRANT SELECT, INSERT ON account_statement_entries
TO ledgerlab_app;

GRANT SELECT, INSERT, UPDATE ON account_balance_projections
TO ledgerlab_app;
