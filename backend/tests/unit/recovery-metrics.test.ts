
import { describe, expect, it } from "vitest";

import { RecoveryMetrics } from "../../src/failure-lab/recovery-metrics";

describe("RecoveryMetrics", () => {
  it("records successful and failed operation probes", () => {
    const metrics = new RecoveryMetrics();

    metrics.recordOperation(true);
    metrics.recordOperation(true);
    metrics.recordOperation(false);

    expect(metrics.getAvailabilityStatistics()).toEqual({
      attempted: 3,
      successful: 2,
      failed: 1,
      availabilityPercent: (2 / 3) * 100,
    });
  });

  it("returns zero availability when no operations were attempted", () => {
    const metrics = new RecoveryMetrics();

    expect(metrics.getAvailabilityStatistics()).toEqual({
      attempted: 0,
      successful: 0,
      failed: 0,
      availabilityPercent: 0,
    });
  });

  it("records recovery duration", () => {
    const metrics = new RecoveryMetrics();

    const startedAt = metrics.startRecoveryTimer();
    const recovery = metrics.recordRecovery(
      startedAt,
      "successful outbox publication",
    );

    expect(recovery.recoveryTimeMs).toBeGreaterThanOrEqual(0);
    expect(recovery.confirmedBy).toBe(
      "successful outbox publication",
    );

    expect(metrics.getRecoveryStatistics().count).toBe(1);
  });

  it("rejects invalid recovery measurements", () => {
    const metrics = new RecoveryMetrics();

    expect(() =>
      metrics.recordRecovery(-1, "recovered"),
    ).toThrow("Recovery start time must be valid");

    expect(() =>
      metrics.recordRecovery(0, " "),
    ).toThrow("Recovery confirmation cannot be empty");
  });

  it("resets all measurements", () => {
    const metrics = new RecoveryMetrics();

    metrics.recordOperation(true);

    const startedAt = metrics.startRecoveryTimer();
    metrics.recordRecovery(startedAt, "recovered");

    metrics.reset();

    expect(metrics.getAvailabilityStatistics()).toEqual({
      attempted: 0,
      successful: 0,
      failed: 0,
      availabilityPercent: 0,
    });

    expect(metrics.getRecoveryStatistics().count).toBe(0);
  });
});
