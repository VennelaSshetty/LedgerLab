import { randomUUID } from "node:crypto";
import type { IncidentReportInput } from "./incident.generator";
import type { AnomalyEvidenceSnapshot } from "../observability/metrics";

export type EvidenceType = "timeline" | "metrics" | "anomalies" | "logs";

export interface EvidenceItem {
  evidence_id: string;
  type: EvidenceType;
  source: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface EvidenceBundle {
  collected_at: string;
  items: EvidenceItem[];
}

export interface IncidentEvidenceRecorder {
  timeline(stage: string, description: string): void;
  log(level: "info" | "warn" | "error", message: string): void;
  metric(name: string, value: number, unit: string): void;
  snapshot(): {
    timeline: Array<{ timestamp: string; stage: string; description: string }>;
    logs: Array<{ timestamp: string; level: string; message: string }>;
    metrics: Array<{ timestamp: string; name: string; value: number; unit: string }>;
  };
}

export function createIncidentEvidenceRecorder(): IncidentEvidenceRecorder {
  const timeline: Array<{ timestamp: string; stage: string; description: string }> = [];
  const logs: Array<{ timestamp: string; level: string; message: string }> = [];
  const metrics: Array<{ timestamp: string; name: string; value: number; unit: string }> = [];

  return {
    timeline(stage, description) {
      timeline.push({ timestamp: new Date().toISOString(), stage, description });
    },
    log(level, message) {
      logs.push({ timestamp: new Date().toISOString(), level, message });
    },
    metric(name, value, unit) {
      metrics.push({ timestamp: new Date().toISOString(), name, value, unit });
    },
    snapshot() {
      return {
        timeline: timeline.map((item) => ({ ...item })),
        logs: logs.map((item) => ({ ...item })),
        metrics: metrics.map((item) => ({ ...item })),
      };
    },
  };
}

export function collectIncidentEvidence(
  input: IncidentReportInput,
  anomalySnapshots: AnomalyEvidenceSnapshot[],
  recorded: ReturnType<IncidentEvidenceRecorder["snapshot"]>,
): EvidenceBundle {
  const items: EvidenceItem[] = [];

  function add(
    type: EvidenceType,
    source: string,
    data: Record<string, unknown>,
    timestamp = new Date().toISOString(),
  ): void {
    items.push({
      evidence_id: `EV-${String(items.length + 1).padStart(3, "0")}`,
      type,
      source,
      timestamp,
      data,
    });
  }

  for (const event of recorded.timeline) {
    add("timeline", "failure-lab-test", {
      stage: event.stage,
      description: event.description,
    }, event.timestamp);
  }

  if (recorded.timeline.length === 0) {
    add("timeline", "failure-lab-test-input", {
      stage: "incident-context",
      baseline: input.baseline,
      fault: input.fault,
      recovery: input.recovery,
      confirmation: input.confirmedBy,
      timestampQuality: "report-generation-time; event timestamps not recorded",
    });
  }

  add("metrics", "RecoveryMetrics", {
    recoveryTimeMs: input.recoveryTimeMs,
    recoveryMeasurement: input.scenario === "database-latency"
      ? "fault-removal time; not independently measured application recovery"
      : "recorded recovery duration",
    availability: input.availability ?? null,
  });

  add("metrics", "FailureLabInvariantVerifier", {
    invariantResults: input.invariants,
  });

  for (const metric of recorded.metrics) {
    add("metrics", "FailureLab-test-measurement", {
      name: metric.name,
      value: metric.value,
      unit: metric.unit,
    }, metric.timestamp);
  }

  if (anomalySnapshots.length === 0) {
    add("anomalies", "observability/metrics.ts", {
      captureStatus: "unavailable",
      reason: "No detector snapshots were available at report generation.",
    });
  } else {
    for (const snapshot of anomalySnapshots) {
      add("anomalies", "AnomalyDetector", { ...snapshot }, snapshot.observedAt);
    }
  }

  if (recorded.logs.length === 0) {
    add("logs", "failure-lab-test", {
      captureStatus: "unavailable",
      reason: "No log excerpts were explicitly recorded.",
    });
  } else {
    for (const entry of recorded.logs) {
      add("logs", "failure-lab-test-console", {
        level: entry.level,
        message: entry.message,
      }, entry.timestamp);
    }
  }

  return { collected_at: new Date().toISOString(), items };
}
