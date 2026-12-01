
import { performance } from "node:perf_hooks";

import {
  LatencyHistogram,
  type LatencyStatistics,
} from "./latency-histogram";

export interface AvailabilityStatistics {
  readonly attempted: number;
  readonly successful: number;
  readonly failed: number;
  readonly availabilityPercent: number;
}

export interface RecoveryMeasurement {
  readonly recoveryTimeMs: number;
  readonly confirmedBy: string;
}

export class RecoveryMetrics {
  private readonly recoveryHistogram = new LatencyHistogram();

  private attempted = 0;
  private successful = 0;

  /**
   * Starts a recovery timer.
   */
  startRecoveryTimer(): number {
    return performance.now();
  }

  /**
   * Records recovery after the affected operation succeeds.
   */
  recordRecovery(
    startedAt: number,
    confirmedBy: string,
  ): RecoveryMeasurement {
    if (!Number.isFinite(startedAt) || startedAt < 0) {
      throw new Error("Recovery start time must be valid");
    }

    if (!confirmedBy.trim()) {
      throw new Error("Recovery confirmation cannot be empty");
    }

    const recoveryTimeMs = performance.now() - startedAt;

    this.recoveryHistogram.record(recoveryTimeMs);

    return {
      recoveryTimeMs,
      confirmedBy,
    };
  }

  /**
   * Records one real operation probe.
   */
  recordOperation(success: boolean): void {
    this.attempted++;

    if (success) {
      this.successful++;
    }
  }

  /**
   * Returns operation availability statistics.
   */
  getAvailabilityStatistics(): AvailabilityStatistics {
    const failed = this.attempted - this.successful;

    return {
      attempted: this.attempted,
      successful: this.successful,
      failed,
      availabilityPercent:
        this.attempted === 0
          ? 0
          : (this.successful / this.attempted) * 100,
    };
  }

  /**
   * Returns recovery-time percentile statistics.
   */
  getRecoveryStatistics(): LatencyStatistics {
    return this.recoveryHistogram.getStatistics();
  }

  /**
   * Resets all collected measurements.
   */
  reset(): void {
    this.recoveryHistogram.reset();
    this.attempted = 0;
    this.successful = 0;
  }
}
