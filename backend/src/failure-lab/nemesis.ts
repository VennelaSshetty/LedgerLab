import { performance } from "node:perf_hooks";

import {
  FaultController,
  type ActiveFault,
  type FailureLabProxy,
} from "./fault.controller";
import {
  LatencyHistogram,
  type LatencyStatistics,
} from "./latency-histogram";
import type { ToxicStream } from "./toxiproxy.client";

export interface LatencyFaultConfig {
  proxyName: FailureLabProxy;
  stream: ToxicStream;
  latencyMs: number;
  jitterMs?: number;
}

export interface NemesisRunResult<T> {
  experimentName: string;
  result: T;
  faults: ActiveFault[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

export class Nemesis {
  private readonly durationHistogram = new LatencyHistogram();

  constructor(
    private readonly controller: FaultController,
  ) {}

  async run<T>(
    experimentName: string,
    faults: LatencyFaultConfig[],
    experiment: () => Promise<T>,
  ): Promise<NemesisRunResult<T>> {
    if (!experimentName.trim()) {
      throw new Error("Experiment name cannot be empty");
    }

    if (faults.length === 0) {
      throw new Error("An experiment must define at least one fault");
    }

    const startedAt = new Date();
    const startTime = performance.now();

    const activeFaults: ActiveFault[] = [];

    let result!: T;
    let experimentError: unknown;
    let experimentFailed = false;

    try {
      for (const config of faults) {
        const fault = await this.controller.injectLatency(
          config.proxyName,
          config.stream,
          config.latencyMs,
          config.jitterMs ?? 0,
        );

        activeFaults.push(fault);
      }

      result = await experiment();
    } catch (error) {
      experimentFailed = true;
      experimentError = error;
    }

    let cleanupError: unknown;
    let cleanupFailed = false;

    try {
      await this.controller.cleanup(
        activeFaults.map((fault) => fault.id),
      );
    } catch (error) {
      cleanupFailed = true;
      cleanupError = error;
    }

    const completedAt = new Date();
    const durationMs = performance.now() - startTime;

    // Record every experiment attempt, including failed attempts.
    this.durationHistogram.record(durationMs);

    if (experimentFailed && cleanupFailed) {
      throw new AggregateError(
        [experimentError, cleanupError],
        `Experiment "${experimentName}" failed and cleanup also failed`,
      );
    }

    if (experimentFailed) {
      throw experimentError;
    }

    if (cleanupFailed) {
      throw cleanupError;
    }

    return {
      experimentName,
      result,
      faults: activeFaults,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs,
    };
  }

  /**
   * Returns aggregate experiment-duration statistics.
   */
  getDurationStatistics(): LatencyStatistics {
    return this.durationHistogram.getStatistics();
  }

  /**
   * Clears all recorded experiment durations.
   */
  resetDurationStatistics(): void {
    this.durationHistogram.reset();
  }
}