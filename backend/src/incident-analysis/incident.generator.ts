import type { AvailabilityStatistics } from "../failure-lab/recovery-metrics";
import type { VerificationResult } from "../verifier/check-all";

export type FailureScenario =
  | "database-latency"
  | "database-connection-drop"
  | "api-crash"
  | "consumer-crash"
  | "publisher-crash"
  | "kafka-broker-outage";

export interface IncidentReportInput {
  scenario: FailureScenario;
  baseline: string;
  fault: string;
  recovery: string;
  recoveryTimeMs: number;
  confirmedBy: string;
  availability?: AvailabilityStatistics;
  invariants: VerificationResult[];
}

export interface IncidentReport {
  title: string;
  scenario: FailureScenario;
  faultType: string;
  rootCause: string;
  baseline: string;
  observedFault: string;
  impact: string;
  recovery: string;
  recoveryTimeMs: number;
  confirmedBy: string;
  invariantSummary: {
    total: number;
    passed: number;
    failed: number;
    notVerified: number;
    overallStatus: "PASS" | "FAIL" | "NOT VERIFIED";
  };
  invariants: VerificationResult[];
}

const INCIDENT_TEMPLATES: Record<
  FailureScenario,
  { title: string; faultType: string; rootCause: string }
> = {
  "database-latency": {
    title: "Database Latency Incident",
    faultType: "DATABASE_LATENCY",
    rootCause: "Artificial latency was introduced in the PostgreSQL connection path through Toxiproxy.",
  },
  "database-connection-drop": {
    title: "Database Connection Drop Incident",
    faultType: "DATABASE_CONNECTION_DROP",
    rootCause: "The PostgreSQL connection was interrupted by an injected connection-reset fault.",
  },
  "api-crash": {
    title: "API Crash Incident",
    faultType: "API_CRASH",
    rootCause: "The API worker process was terminated before the database transaction committed.",
  },
  "consumer-crash": {
    title: "Kafka Consumer Crash Incident",
    faultType: "CONSUMER_CRASH",
    rootCause: "The consumer process was terminated after database processing but before Kafka offset acknowledgement.",
  },
  "publisher-crash": {
    title: "Outbox Publisher Crash Incident",
    faultType: "PUBLISHER_CRASH",
    rootCause: "The publisher process was terminated after Kafka publication but before PostgreSQL acknowledgement.",
  },
  "kafka-broker-outage": {
    title: "Kafka Broker Outage Incident",
    faultType: "KAFKA_BROKER_OUTAGE",
    rootCause: "The Kafka broker was stopped while transfer events were being published.",
  },
};

export function generateIncidentReport(
  input: IncidentReportInput,
): IncidentReport {
  if (!Number.isFinite(input.recoveryTimeMs) || input.recoveryTimeMs < 0) {
    throw new Error("Recovery time must be a finite non-negative number.");
  }

  if (!input.confirmedBy.trim()) {
    throw new Error("Recovery confirmation must not be empty.");
  }

  const template = INCIDENT_TEMPLATES[input.scenario];

  if (!template) {
    throw new Error(`Unsupported Failure Lab scenario: ${input.scenario}`);
  }

  const passed = input.invariants.filter((item) => item.status === "PASS").length;
  const failed = input.invariants.filter((item) => item.status === "FAIL").length;
  const notVerified = input.invariants.filter(
    (item) => item.status === "NOT VERIFIED",
  ).length;

  const overallStatus =
    failed > 0 ? "FAIL" : notVerified > 0 ? "NOT VERIFIED" : "PASS";

  const impact = input.availability
    ? `${input.availability.availabilityPercent.toFixed(2)}% operation availability (${input.availability.successful} successful, ${input.availability.failed} failed out of ${input.availability.attempted} attempts).`
    : "Operation availability was not measured for this scenario.";

  return {
    title: template.title,
    scenario: input.scenario,
    faultType: template.faultType,
    rootCause: template.rootCause,
    baseline: input.baseline,
    observedFault: input.fault,
    impact,
    recovery: input.recovery,
    recoveryTimeMs: input.recoveryTimeMs,
    confirmedBy: input.confirmedBy,
    invariantSummary: {
      total: input.invariants.length,
      passed,
      failed,
      notVerified,
      overallStatus,
    },
    invariants: input.invariants.map((item) => ({ ...item })),
  };
}
