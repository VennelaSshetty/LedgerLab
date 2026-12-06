
import { useState } from "react";

type TransferRequest = {
  fromAccountId: string;
  toAccountId: string;
  amountPaise: string;
  idempotencyKey: string;
};

type TransferResponse = {
  status: number;
  statusText: string;
  replayed: boolean;
  request: TransferRequest;
  requestId: string | null;
  correlationId: string | null;
  body: unknown;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function generateIdempotencyKey() {
  return crypto.randomUUID();
}

function rupeesToPaise(value: string): string | null {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) {
    return null;
  }

  const [rupees, paise = ""] = value.trim().split(".");

  const amount =
    BigInt(rupees) * 100n +
    BigInt(paise.padEnd(2, "0"));

  return amount > 0n ? amount.toString() : null;
}

export default function TransfersPage() {
  const [fromAccountId, setFromAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [amount, setAmount] = useState("");
 const [idempotencyKey, setIdempotencyKey] =
  useState<string>(generateIdempotencyKey);

  const [lastSubmittedRequest, setLastSubmittedRequest] =
    useState<TransferRequest | null>(null);

  const [response, setResponse] =
    useState<TransferResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  async function sendRequest(
    request: TransferRequest,
    isRetry: boolean
  ) {
    setLoading(true);
    setFormError("");

    try {
      const result = await fetch("/api/transfers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": request.idempotencyKey,
        },
        body: JSON.stringify({
          fromAccountId: request.fromAccountId,
          toAccountId: request.toAccountId,
          amountPaise: request.amountPaise,
        }),
      });

      const text = await result.text();

      let body: unknown;

      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }

      setResponse({
        status: result.status,
        statusText: result.statusText,
        replayed: result.status === 200,
        request,
        requestId: result.headers.get("X-Request-ID"),
        correlationId: result.headers.get("X-Correlation-ID"),
        body,
      });

    } catch (error) {
      setResponse({
        status: 0,
        statusText: "Network error",
        replayed: false,
        request,
        requestId: null,
        correlationId: null,
        body: {
          error:
            error instanceof Error
              ? error.message
              : "Unable to reach the transfer API.",
          note: "The transfer outcome may be unknown. Retry using the same saved request.",
        },
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const from = fromAccountId.trim();
    const to = toAccountId.trim();
    const amountPaise = rupeesToPaise(amount);

    if (!UUID_REGEX.test(from) || !UUID_REGEX.test(to)) {
      setFormError("Enter valid UUIDs for both accounts.");
      return;
    }

    if (from === to) {
      setFormError("Sender and receiver accounts must be different.");
      return;
    }

    if (!amountPaise) {
      setFormError("Enter a valid positive amount with at most 2 decimal places.");
      return;
    }

    const request: TransferRequest = {
      fromAccountId: from,
      toAccountId: to,
      amountPaise,
      idempotencyKey,
    };

    // Preserve an immutable copy for retry.
    setLastSubmittedRequest(request);

    // Prepare a fresh key for the next new transfer.
    setIdempotencyKey(generateIdempotencyKey());

    await sendRequest(request, false);
  }

  async function handleRetry() {
    if (!lastSubmittedRequest || loading) return;

    // Reuses the exact original payload and idempotency key.
    await sendRequest(lastSubmittedRequest, true);
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">MONEY MOVEMENT</div>
          <h1>Transfers</h1>
          <p className="page-description">
            Initiate and inspect reliable account-to-account transfers.
          </p>
        </div>

        <div className="balance-status">
          <span className="status-dot neutral" />
          <div>
            <strong>Books balance</strong>
            <span>Use existing account IDs</span>
          </div>
        </div>
      </section>

      <div className="transfer-layout">
        <section className="transfer-panel">
          <h2>New transfer</h2>
          <p className="transfer-subtitle">
            Transfer funds between two existing accounts.
          </p>

          <form className="transfer-form" onSubmit={handleSubmit}>
            <label htmlFor="from-account">From account ID</label>
            <input
              id="from-account"
              type="text"
              placeholder="Sender account UUID"
              value={fromAccountId}
              onChange={(e) => setFromAccountId(e.target.value)}
              required
            />

            <label htmlFor="to-account">To account ID</label>
            <input
              id="to-account"
              type="text"
              placeholder="Receiver account UUID"
              value={toAccountId}
              onChange={(e) => setToAccountId(e.target.value)}
              required
            />

            <label htmlFor="transfer-amount">Amount (₹)</label>
            <input
              id="transfer-amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />

            <label htmlFor="idempotency-key">
              Idempotency key (next request)
            </label>
            <input
              id="idempotency-key"
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              required
            />

            <div className="transfer-actions">
              <button
                type="submit"
                className="primary-button"
                disabled={loading}
              >
                {loading ? "Sending..." : "Send transfer"}
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={handleRetry}
                disabled={!lastSubmittedRequest || loading}
              >
                Retry same request
              </button>
            </div>

            {formError && (
              <div className="transfer-note">
                {formError}
              </div>
            )}
          </form>

          <div className="transfer-note">
            Retry always uses the previously submitted payload and key,
            even if you edit the form afterward.
          </div>
        </section>

        <section className="transfer-panel response-panel">
          <h2>Server response</h2>
          <p className="transfer-subtitle">
            Actual response from POST /api/transfers.
          </p>

          {!response ? (
            <div className="response-empty">
              <span className="status-dot neutral" />
              <strong>No transfer submitted</strong>
              <p>
                HTTP status, transfer details and server errors
                will appear here.
              </p>
            </div>
          ) : (
            <div className="transfer-response">
              <div className="response-empty">
                <span
                  className={`status-dot ${
                    response.status >= 200 &&
                    response.status < 300
                      ? "neutral"
                      : "neutral"
                  }`}
                />
                <strong>
                  {response.status === 0
                    ? "Network error"
                    : `HTTP ${response.status} ${response.statusText}`}
                </strong>

                <p>
                  {response.replayed
                    ? "Idempotent replay: original transfer returned; no second transfer created."
                    : "Response received from the transfer API."}
                </p>
              </div>

              <div className="transfer-note">
                <strong>Submitted idempotency key</strong>
                <p>{response.request.idempotencyKey}</p>
              </div>

              <div className="transfer-note">
                <strong>Request ID</strong>
                <p>{response.requestId ?? "Not provided"}</p>
              </div>

              <div className="transfer-note">
                <strong>Correlation ID</strong>
                <p>{response.correlationId ?? "Not provided"}</p>
              </div>

              <div className="transfer-note">
                <strong>Submitted payload</strong>
                <pre>
                  {JSON.stringify(
                    {
                      fromAccountId: response.request.fromAccountId,
                      toAccountId: response.request.toAccountId,
                      amountPaise: response.request.amountPaise,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>

              <div className="transfer-note">
                <strong>API response body</strong>
                <pre>
                  {JSON.stringify(response.body, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>

      <footer className="dashboard-footer">
        <span>LedgerLab · Reliable money movement</span>
        <span>Transfers · Live API integration</span>
      </footer>
    </>
  );
}
