-- Track successfully processed events per logical consumer.
-- The row is inserted in the same transaction as the business effect.

CREATE TABLE processed_events (
    consumer_name TEXT NOT NULL,
    event_id TEXT NOT NULL,
    event_type TEXT NOT NULL
        CHECK (event_type IN ('ACCOUNT_DEBITED', 'ACCOUNT_CREDITED')),
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT processed_events_pkey
        PRIMARY KEY (consumer_name, event_id)
);

-- The application may record and check processed events,
-- but cannot modify or delete processing history.
REVOKE ALL ON TABLE processed_events FROM ledgerlab_app;

GRANT SELECT, INSERT
ON TABLE processed_events
TO ledgerlab_app;