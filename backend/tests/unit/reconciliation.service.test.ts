
import { describe, it, expect } from "vitest";
import {
  reconcileBalances,
  type ReconciliationIssueCode,
} from "../../src/services/reconciliation.service";
import type { ReconciliationSnapshot } from "../../src/services/reconciliation-data.service";

const ACCOUNT_A = "10000000-0000-4000-8000-000000000001";
const ACCOUNT_B = "20000000-0000-4000-8000-000000000002";

function createSnapshot(
  overrides: Partial<ReconciliationSnapshot> = {},
): ReconciliationSnapshot {
  return {
    ledgerBalances: [
      {
        accountId: ACCOUNT_A,
        openingBalancePaise: "10000",
        netLedgerChangePaise: "-2000",
        expectedBalancePaise: "8000",
        ledgerEntryCount: "2",
        latestEntrySequence: "10",
      },
    ],
    cachedBalances: [
      {
        accountId: ACCOUNT_A,
        cachedBalancePaise: "8000",
      },
    ],
    projectionBalances: [
      {
        accountId: ACCOUNT_A,
        projectionBalancePaise: "8000",
        lastEntrySequence: "10",
      },
    ],
    ...overrides,
  };
}

function issueCodes(snapshot: ReconciliationSnapshot): ReconciliationIssueCode[] {
  return reconcileBalances(snapshot).issues.map((issue) => issue.code);
}

describe("reconcileBalances", () => {
  it("recognizes matching balances across all three datasets", () => {
    const result = reconcileBalances(createSnapshot());

    expect(result.totalAccounts).toBe(1);
    expect(result.consistentAccounts).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it("detects a cached balance mismatch", () => {
    const result = reconcileBalances(
      createSnapshot({
        cachedBalances: [
          { accountId: ACCOUNT_A, cachedBalancePaise: "7500" },
        ],
      }),
    );

    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "CACHED_BALANCE_MISMATCH",
        expectedBalancePaise: "8000",
        actualBalancePaise: "7500",
        differencePaise: "-500",
      }),
    );
  });

  it("detects a projection balance mismatch", () => {
    expect(
      issueCodes(
        createSnapshot({
          projectionBalances: [
            {
              accountId: ACCOUNT_A,
              projectionBalancePaise: "9000",
              lastEntrySequence: "10",
            },
          ],
        }),
      ),
    ).toContain("PROJECTION_BALANCE_MISMATCH");
  });

  it("reports a missing projection when ledger entries exist", () => {
    expect(
      issueCodes(
        createSnapshot({ projectionBalances: [] }),
      ),
    ).toContain("MISSING_PROJECTION");
  });

  it("does not flag a missing projection for an account without ledger entries", () => {
    const result = reconcileBalances(
      createSnapshot({
        ledgerBalances: [
          {
            accountId: ACCOUNT_A,
            openingBalancePaise: "5000",
            netLedgerChangePaise: "0",
            expectedBalancePaise: "5000",
            ledgerEntryCount: "0",
            latestEntrySequence: "0",
          },
        ],
        cachedBalances: [
          { accountId: ACCOUNT_A, cachedBalancePaise: "5000" },
        ],
        projectionBalances: [],
      }),
    );

    expect(result.issues).toHaveLength(0);
    expect(result.consistentAccounts).toBe(1);
  });

  it("reports a missing opening balance", () => {
    expect(
      issueCodes(
        createSnapshot({
          ledgerBalances: [
            {
              accountId: ACCOUNT_A,
              openingBalancePaise: null,
              netLedgerChangePaise: "1000",
              expectedBalancePaise: null,
              ledgerEntryCount: "1",
              latestEntrySequence: "1",
            },
          ],
        }),
      ),
    ).toContain("MISSING_OPENING_BALANCE");
  });

  it("detects negative ledger-derived balances", () => {
    expect(
      issueCodes(
        createSnapshot({
          ledgerBalances: [
            {
              accountId: ACCOUNT_A,
              openingBalancePaise: "1000",
              netLedgerChangePaise: "-2000",
              expectedBalancePaise: "-1000",
              ledgerEntryCount: "1",
              latestEntrySequence: "1",
            },
          ],
        }),
      ),
    ).toContain("INVALID_LEDGER_BALANCE");
  });

  it("detects balances exceeding the PostgreSQL BIGINT maximum", () => {
    expect(
      issueCodes(
        createSnapshot({
          ledgerBalances: [
            {
              accountId: ACCOUNT_A,
              openingBalancePaise: "9223372036854775807",
              netLedgerChangePaise: "1",
              expectedBalancePaise: "9223372036854775808",
              ledgerEntryCount: "1",
              latestEntrySequence: "1",
            },
          ],
        }),
      ),
    ).toContain("INVALID_LEDGER_BALANCE");
  });

  it("handles zero balances correctly", () => {
    const result = reconcileBalances(
      createSnapshot({
        ledgerBalances: [
          {
            accountId: ACCOUNT_A,
            openingBalancePaise: "1000",
            netLedgerChangePaise: "-1000",
            expectedBalancePaise: "0",
            ledgerEntryCount: "2",
            latestEntrySequence: "10",
          },
        ],
        cachedBalances: [
          { accountId: ACCOUNT_A, cachedBalancePaise: "0" },
        ],
        projectionBalances: [
          {
            accountId: ACCOUNT_A,
            projectionBalancePaise: "0",
            lastEntrySequence: "10",
          },
        ],
      }),
    );

    expect(result.consistentAccounts).toBe(1);
    expect(result.issues).toHaveLength(0);
  });

  it("preserves exact BIGINT maximum precision", () => {
    const maximum = "9223372036854775807";

    const result = reconcileBalances(
      createSnapshot({
        ledgerBalances: [
          {
            accountId: ACCOUNT_A,
            openingBalancePaise: maximum,
            netLedgerChangePaise: "0",
            expectedBalancePaise: maximum,
            ledgerEntryCount: "0",
            latestEntrySequence: "0",
          },
        ],
        cachedBalances: [
          { accountId: ACCOUNT_A, cachedBalancePaise: maximum },
        ],
        projectionBalances: [
          {
            accountId: ACCOUNT_A,
            projectionBalancePaise: maximum,
            lastEntrySequence: "0",
          },
        ],
      }),
    );

    expect(result.issues).toHaveLength(0);
    expect(result.consistentAccounts).toBe(1);
  });

  it("reports projection sequence lag separately from balance mismatch", () => {
    const result = reconcileBalances(
      createSnapshot({
        projectionBalances: [
          {
            accountId: ACCOUNT_A,
            projectionBalancePaise: "8000",
            lastEntrySequence: "8",
          },
        ],
      }),
    );

    expect(result.issues.map((issue) => issue.code)).toEqual([
      "PROJECTION_LAG",
    ]);
  });

  it("detects a projection sequence ahead of the ledger", () => {
    expect(
      issueCodes(
        createSnapshot({
          projectionBalances: [
            {
              accountId: ACCOUNT_A,
              projectionBalancePaise: "8000",
              lastEntrySequence: "12",
            },
          ],
        }),
      ),
    ).toContain("PROJECTION_AHEAD");
  });

  it("detects unexpected cached and projection records", () => {
    const result = reconcileBalances({
      ledgerBalances: [],
      cachedBalances: [
        { accountId: ACCOUNT_B, cachedBalancePaise: "5000" },
      ],
      projectionBalances: [
        {
          accountId: ACCOUNT_B,
          projectionBalancePaise: "5000",
          lastEntrySequence: "0",
        },
      ],
    });

    expect(result.totalAccounts).toBe(1);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      "UNEXPECTED_CACHED_RECORD",
      "UNEXPECTED_PROJECTION_RECORD",
    ]);
  });

  it("detects a missing cached balance", () => {
    expect(
      issueCodes(
        createSnapshot({ cachedBalances: [] }),
      ),
    ).toContain("MISSING_CACHED_BALANCE");
  });

  it("processes multiple sorted accounts in one scan", () => {
    const result = reconcileBalances(
      createSnapshot({
        ledgerBalances: [
          {
            accountId: ACCOUNT_A,
            openingBalancePaise: "1000",
            netLedgerChangePaise: "0",
            expectedBalancePaise: "1000",
            ledgerEntryCount: "0",
            latestEntrySequence: "0",
          },
          {
            accountId: ACCOUNT_B,
            openingBalancePaise: "2000",
            netLedgerChangePaise: "0",
            expectedBalancePaise: "2000",
            ledgerEntryCount: "0",
            latestEntrySequence: "0",
          },
        ],
        cachedBalances: [
          { accountId: ACCOUNT_A, cachedBalancePaise: "1000" },
          { accountId: ACCOUNT_B, cachedBalancePaise: "2000" },
        ],
        projectionBalances: [],
      }),
    );

    expect(result.totalAccounts).toBe(2);
    expect(result.consistentAccounts).toBe(2);
    expect(result.issues).toHaveLength(0);
  });
});
