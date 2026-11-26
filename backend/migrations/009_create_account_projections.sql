
-- ============================================
-- LEDGERLAB: ACCOUNT PROJECTIONS
-- Migration: 009_create_account_projections.sql
-- ============================================

-- 1. Add authoritative ordering to ledger entries.
-- The sequence is allocated when a ledger row is inserted.
ALTER TABLE ledger_entries
ADD COLUMN entry_sequence BIGINT GENERATED ALWAYS AS IDENTITY;

-- Allow a statement row to reference a ledger entry
-- while ensuring that it belongs to the same account.
ALTER TABLE ledger_entries
ADD CONSTRAINT ledger_entries_id_account_unique
UNIQUE (id, account_id);


-- 2. Account statement projection.
CREATE TABLE account_statement_entries (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    account_id UUID NOT NULL
        REFERENCES accounts(id),

    event_id TEXT NOT NULL,

    ledger_entry_id UUID NOT NULL,

    transfer_id UUID NOT NULL
        REFERENCES transfers(id),

    entry_type VARCHAR(10) NOT NULL
        CHECK (entry_type IN ('DEBIT', 'CREDIT')),

    amount_paise BIGINT NOT NULL
        CHECK (amount_paise > 0),

    entry_sequence BIGINT NOT NULL
        CHECK (entry_sequence > 0),

    occurred_at TIMESTAMPTZ NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT statement_unique_account_event
        UNIQUE (account_id, event_id),

    CONSTRAINT statement_unique_ledger_entry
        UNIQUE (ledger_entry_id),

    CONSTRAINT statement_unique_account_sequence
        UNIQUE (account_id, entry_sequence),

    CONSTRAINT statement_source_ledger_entry_fk
        FOREIGN KEY (ledger_entry_id, account_id)
        REFERENCES ledger_entries(id, account_id)
);


-- 3. Running-balance projection.
CREATE TABLE account_balance_projections (
    account_id UUID PRIMARY KEY
        REFERENCES accounts(id),

    balance_paise BIGINT NOT NULL
        CHECK (balance_paise >= 0),

    last_entry_sequence BIGINT NOT NULL DEFAULT 0
        CHECK (last_entry_sequence >= 0),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- 4. Indexes for statement queries.
CREATE INDEX idx_statement_account_sequence
ON account_statement_entries(account_id, entry_sequence DESC);

CREATE INDEX idx_statement_transfer
ON account_statement_entries(transfer_id);


-- 5. Application permissions.
REVOKE ALL ON TABLE account_statement_entries FROM ledgerlab_app;
GRANT SELECT, INSERT
ON TABLE account_statement_entries
TO ledgerlab_app;

REVOKE ALL ON TABLE account_balance_projections FROM ledgerlab_app;
GRANT SELECT, INSERT, UPDATE
ON TABLE account_balance_projections
TO ledgerlab_app;

-- The consumer needs to read the authoritative ledger.
GRANT SELECT ON TABLE ledger_entries TO ledgerlab_app;

-- Allow the application to use identity sequences without
-- granting it permission to alter or delete projection rows.
DO $$
DECLARE
    seq_name TEXT;
BEGIN
    FOREACH seq_name IN ARRAY ARRAY[
        pg_get_serial_sequence(
            'public.ledger_entries',
            'entry_sequence'
        ),
        pg_get_serial_sequence(
            'public.account_statement_entries',
            'id'
        )
    ]
    LOOP
        EXECUTE format(
            'GRANT USAGE, SELECT ON SEQUENCE %s TO ledgerlab_app',
            seq_name::regclass
        );
    END LOOP;
END;
$$;
