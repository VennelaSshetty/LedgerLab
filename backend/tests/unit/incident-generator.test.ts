import { describe, expect, it } from "vitest";
import {
  generateIncidentReport,
  type FailureScenario,
  type IncidentReportInput,
} from "../../src/incident-analysis/incident.generator";

const scenarios: FailureScenario[] = [
  "database-latency",
  "database-connection-drop",
  "api-crash",
  "consumer-crash",
  "publisher-crash",
  "kafka-broker-outage",
];

function createInput(scenario: FailureScenario): IncidentReportInput {
  return {
    scenario,
    baseline: "System operating normally",
    fault: "Fault injected",
    recovery: "System recovered",
    recoveryTimeMs: 1250,
    confirmedBy: "Recovery operation succeeded",
    invariants: [
      { invariant: "I1", name: "Total money", status: "PASS", message: "Verified" },
      { invariant: "I3", name: "No negative balances", status: "PASS", message: "Verified" },
    ],
  };
}

describe("Deterministic Incident Generator", () => {
  it.each(scenarios)("classifies the %s scenario", (scenario) => {
    const report = generateIncidentReport(createInput(scenario));

    expect(report.scenario).toBe(scenario);
    expect(report.faultType).toBeTruthy();
    expect(report.rootCause).toBeTruthy();
    expect(report.recoveryTimeMs).toBe(1250);
  });

  it("summarizes invariant results correctly", () => {
    const input = createInput("api-crash");
    input.invariants.push({
      invariant: "I4",
      name: "Exactly once",
      status: "NOT VERIFIED",
      message: "Could not verify",
    });

    const report = generateIncidentReport(input);

    expect(report.invariantSummary).toEqual({
      total: 3,
      passed: 2,
      failed: 0,
      notVerified: 1,
      overallStatus: "NOT VERIFIED",
    });
  });

  it("marks the incident verification as failed when an invariant fails", () => {
    const input = createInput("publisher-crash");
    input.invariants[0].status = "FAIL";

    const report = generateIncidentReport(input);

    expect(report.invariantSummary.overallStatus).toBe("FAIL");
    expect(report.invariantSummary.failed).toBe(1);
  });

  it("reports availability when measured", () => {
    const input = createInput("database-latency");
    input.availability = {
      attempted: 100,
      successful: 95,
      failed: 5,
      availabilityPercent: 95,
    };

    const report = generateIncidentReport(input);

    expect(report.impact).toContain("95.00%");
    expect(report.impact).toContain("95 successful");
  });

  it("clearly reports unavailable availability measurements", () => {
    const report = generateIncidentReport(createInput("consumer-crash"));

    expect(report.impact).toContain("not measured");
  });

  it("rejects invalid recovery durations", () => {
    const input = createInput("api-crash");
    input.recoveryTimeMs = -1;

    expect(() => generateIncidentReport(input)).toThrow(
      "Recovery time must be a finite non-negative number.",
    );
  });

  it("rejects missing recovery confirmation", () => {
    const input = createInput("api-crash");
    input.confirmedBy = " ";

    expect(() => generateIncidentReport(input)).toThrow(
      "Recovery confirmation must not be empty.",
    );
  });
});
