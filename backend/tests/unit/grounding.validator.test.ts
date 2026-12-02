import { describe, expect, it } from "vitest";
import { validateGrounding } from "../../src/incident-analysis/grounding.validator";
import type { EvidenceBundle } from "../../src/incident-analysis/evidence.collector";
import type { AiIncidentAnalysis } from "../../src/incident-analysis/ollama.client";

const evidence: EvidenceBundle = {
  collected_at: "2026-12-02T10:00:00.000Z",
  items: [
    {
      evidence_id: "EV-001",
      type: "timeline",
      source: "failure-lab",
      timestamp: "2026-12-02T09:00:00.000Z",
      data: { message: "Kafka broker stopped during transfer processing." },
    },
    {
      evidence_id: "EV-002",
      type: "metrics",
      source: "recovery-metrics",
      timestamp: "2026-12-02T09:01:00.000Z",
      data: { recoveryTimeMs: 12000 },
    },
   {
  evidence_id: "EV-003",
  type: "timeline",
  source: "report-writer",
  timestamp: "2026-12-02T09:02:00.000Z",
  data: {
    message:
      "HTML failure report generated: C:\\Users\\venne\\Downloads\\LedgerLab\\backend\\reports\\failure-lab\\kafka-broker-outage.html",
  },
},
  ],
};

function makeAnalysis(
  overrides: Partial<AiIncidentAnalysis> = {},
): AiIncidentAnalysis {
  return {
    summary: "Kafka broker stopped during transfer processing.",
    likelyRootCause: "The Kafka broker stopped.",
    impactAssessment: "The recorded evidence describes the broker outage.",
    recoveryAssessment: "Recovery took 12 seconds.",
    claims: [
      {
        claim: "The Kafka broker stopped during transfer processing.",
        evidenceIds: ["EV-001"],
      },
    ],
    limitations: ["The evidence does not establish further impact."],
    ...overrides,
  };
}

describe("validateGrounding", () => {
 it("accepts a claim supported by its cited evidence", () => {
  const result = validateGrounding(makeAnalysis(), evidence);

  console.log("GROUNDING ISSUES:", result.issues);

  expect(result.accepted).toBe(true);
  expect(result.issues).toHaveLength(0);
});

  it("rejects an unknown evidence ID", () => {
    const result = validateGrounding(
      makeAnalysis({
        claims: [
          {
            claim: "The Kafka broker stopped.",
            evidenceIds: ["EV-999"],
          },
        ],
      }),
      evidence,
    );

    expect(result.accepted).toBe(false);
    expect(result.issues.some(
      (issue) => issue.code === "UNKNOWN_EVIDENCE_ID",
    )).toBe(true);
  });

  it("rejects irrelevant cited evidence", () => {
    const result = validateGrounding(
      makeAnalysis({
        claims: [
          {
            claim: "The Kafka broker stopped during transfer processing.",
            evidenceIds: ["EV-003"],
          },
        ],
      }),
      evidence,
    );

    expect(result.accepted).toBe(false);
    expect(result.issues.some(
      (issue) => issue.code === "IRRELEVANT_EVIDENCE",
    )).toBe(true);
  });

  it("rejects a duration that does not match the evidence", () => {
    const result = validateGrounding(
      makeAnalysis({
        recoveryAssessment: "Recovery took 30 seconds.",
      }),
      evidence,
    );

    expect(result.accepted).toBe(false);
    expect(result.issues.some(
      (issue) => issue.code === "NUMERIC_MISMATCH",
    )).toBe(true);
  });

  it("rejects unsupported claims that no financial or data loss occurred", () => {
    const result = validateGrounding(
      makeAnalysis({
        summary: "Kafka broker stopped with no financial loss or data loss.",
      }),
      evidence,
    );

    expect(result.accepted).toBe(false);
    expect(result.issues.some(
      (issue) => issue.code === "UNSUPPORTED_LOSS_CLAIM",
    )).toBe(true);
  });

  it("rejects a timestamp that is absent from the evidence", () => {
    const result = validateGrounding(
      makeAnalysis({
        summary: "The incident occurred at 2026-12-03T10:00:00Z.",
      }),
      evidence,
    );

    expect(result.accepted).toBe(false);
    expect(result.issues.some(
      (issue) => issue.code === "UNSUPPORTED_TIMESTAMP",
    )).toBe(true);
  });

    it("rejects an analysis with no claims", () => {
    const result = validateGrounding(
      makeAnalysis({ claims: [] }),
      evidence,
    );

    expect(result.accepted).toBe(false);
    expect(result.issues.some(
      (issue) => issue.code === "UNSUPPORTED_CLAIM",
    )).toBe(true);
  });
});