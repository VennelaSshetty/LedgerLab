import {
  FaultController,
  type ActiveFault,
  type FailureLabProxy,
} from "./fault.controller";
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
    const activeFaults: ActiveFault[] = [];

    let result!: T;
    let experimentError: unknown;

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
      experimentError = error;
    }

    let cleanupError: unknown;

    try {
     await this.controller.cleanup(
  activeFaults.map((fault) => fault.id),
);
    } catch (error) {
      cleanupError = error;
    }

    if (experimentError && cleanupError) {
      throw new AggregateError(
        [experimentError, cleanupError],
        `Experiment "${experimentName}" failed and cleanup also failed`,
      );
    }

    if (experimentError) {
      throw experimentError;
    }

    if (cleanupError) {
      throw cleanupError;
    }

    const completedAt = new Date();

    return {
      experimentName,
      result,
      faults: activeFaults,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - startedAt.getTime(),
    };
  }
}
