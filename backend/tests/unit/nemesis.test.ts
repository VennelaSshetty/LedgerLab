import { beforeEach, describe, expect, it, vi } from "vitest";
import { Nemesis } from "../../src/failure-lab/nemesis";
import { FaultController } from "../../src/failure-lab/fault.controller";
import type { ActiveFault } from "../../src/failure-lab/fault.controller";

describe("Nemesis", () => {
  const injectLatency = vi.fn();
  const cleanup = vi.fn();

  const controller = {
    injectLatency,
    cleanup,
  } as unknown as FaultController;

  let nemesis: Nemesis;

  const postgresFault: ActiveFault = {
    id: "fault-1",
    proxyName: "ledgerlab-postgres",
    toxicName: "ledgerlab-nemesis-fault-1",
    type: "latency",
    stream: "downstream",
    latencyMs: 1000,
    jitterMs: 100,
  };

  const kafkaFault: ActiveFault = {
    id: "fault-2",
    proxyName: "ledgerlab-kafka",
    toxicName: "ledgerlab-nemesis-fault-2",
    type: "latency",
    stream: "upstream",
    latencyMs: 2000,
    jitterMs: 0,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    injectLatency.mockResolvedValue(postgresFault);
    cleanup.mockResolvedValue(undefined);
    nemesis = new Nemesis(controller);
  });

  it("runs an experiment and cleans up its faults", async () => {
    const experiment = vi.fn().mockResolvedValue("workload completed");

    const result = await nemesis.run(
      "postgres-latency",
      [
        {
          proxyName: "ledgerlab-postgres",
          stream: "downstream",
          latencyMs: 1000,
          jitterMs: 100,
        },
      ],
      experiment,
    );

    expect(experiment).toHaveBeenCalledOnce();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(result.experimentName).toBe("postgres-latency");
    expect(result.result).toBe("workload completed");
    expect(result.faults).toEqual([postgresFault]);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("supports multiple faults in one experiment", async () => {
    injectLatency
      .mockResolvedValueOnce(postgresFault)
      .mockResolvedValueOnce(kafkaFault);

    const result = await nemesis.run(
      "combined-latency",
      [
        {
          proxyName: "ledgerlab-postgres",
          stream: "downstream",
          latencyMs: 1000,
        },
        {
          proxyName: "ledgerlab-kafka",
          stream: "upstream",
          latencyMs: 2000,
        },
      ],
      async () => "completed",
    );

    expect(injectLatency).toHaveBeenCalledTimes(2);
    expect(result.faults).toEqual([postgresFault, kafkaFault]);
    expect(cleanup).toHaveBeenCalledOnce();
    });

    it("cleans up only its own faults when experiments run concurrently", async () => {
  injectLatency
    .mockResolvedValueOnce(postgresFault)
    .mockResolvedValueOnce(kafkaFault);

  let releaseFirstExperiment!: () => void;
  let signalFirstExperimentStarted!: () => void;

  const firstExperimentGate = new Promise<void>((resolve) => {
    releaseFirstExperiment = resolve;
  });

  const firstExperimentStarted = new Promise<void>((resolve) => {
    signalFirstExperimentStarted = resolve;
  });

  // Start Experiment A and keep its workload running.
  const firstRun = nemesis.run(
    "experiment-a",
    [
      {
        proxyName: "ledgerlab-postgres",
        stream: "downstream",
        latencyMs: 1000,
      },
    ],
    async () => {
      signalFirstExperimentStarted();
      await firstExperimentGate;
      return "experiment A completed";
    },
  );

  // Wait until Experiment A has injected its fault.
  await firstExperimentStarted;

  // Start and finish Experiment B while A is still running.
  const secondRun = await nemesis.run(
    "experiment-b",
    [
      {
        proxyName: "ledgerlab-kafka",
        stream: "upstream",
        latencyMs: 2000,
      },
    ],
    async () => "experiment B completed",
  );

  // B must clean up only its own Kafka fault.
  expect(cleanup).toHaveBeenCalledWith(["fault-2"]);

  // A's PostgreSQL fault must not be included in B's cleanup.
  expect(cleanup).not.toHaveBeenCalledWith(["fault-1"]);

  expect(secondRun.result).toBe("experiment B completed");

  // Allow A to finish.
  releaseFirstExperiment();

  const firstResult = await firstRun;

  // A must clean up only its own PostgreSQL fault.
  expect(cleanup).toHaveBeenCalledWith(["fault-1"]);

  expect(firstResult.result).toBe("experiment A completed");
  });

  it("cleans up when the experiment fails", async () => {
    const experimentError = new Error("simulated workload failure");

    await expect(
      nemesis.run(
        "failing-experiment",
        [
          {
            proxyName: "ledgerlab-postgres",
            stream: "downstream",
            latencyMs: 1000,
          },
        ],
        async () => {
          throw experimentError;
        },
      ),
    ).rejects.toBe(experimentError);

    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("cleans up when fault injection fails partway through", async () => {
    injectLatency
      .mockResolvedValueOnce(postgresFault)
      .mockRejectedValueOnce(new Error("Kafka injection failed"));

    await expect(
      nemesis.run(
        "partial-injection",
        [
          {
            proxyName: "ledgerlab-postgres",
            stream: "downstream",
            latencyMs: 1000,
          },
          {
            proxyName: "ledgerlab-kafka",
            stream: "upstream",
            latencyMs: 2000,
          },
        ],
        async () => "should not execute",
      ),
    ).rejects.toThrow("Kafka injection failed");

    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("reports cleanup failure after a successful experiment", async () => {
    cleanup.mockRejectedValueOnce(
      new Error("simulated cleanup failure"),
    );

    await expect(
      nemesis.run(
        "cleanup-failure",
        [
          {
            proxyName: "ledgerlab-postgres",
            stream: "downstream",
            latencyMs: 1000,
          },
        ],
        async () => "completed",
      ),
    ).rejects.toThrow("simulated cleanup failure");
  });

  it("reports both experiment and cleanup failures", async () => {
    const experimentError = new Error("workload failed");
    const cleanupError = new Error("cleanup failed");

    cleanup.mockRejectedValueOnce(cleanupError);

    try {
      await nemesis.run(
        "double-failure",
        [
          {
            proxyName: "ledgerlab-postgres",
            stream: "downstream",
            latencyMs: 1000,
          },
        ],
        async () => {
          throw experimentError;
        },
      );

      throw new Error("Expected experiment to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).errors).toEqual([
        experimentError,
        cleanupError,
      ]);
    }

    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("rejects an empty experiment name", async () => {
    await expect(
      nemesis.run(" ", [], async () => "completed"),
    ).rejects.toThrow("Experiment name cannot be empty");

    expect(injectLatency).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it("rejects experiments without faults", async () => {
    await expect(
      nemesis.run("no-faults", [], async () => "completed"),
    ).rejects.toThrow("must define at least one fault");

    expect(injectLatency).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

    it("records successful experiment durations", async () => {
    await nemesis.run(
      "experiment-one",
      [
        {
          proxyName: "ledgerlab-postgres",
          stream: "downstream",
          latencyMs: 100,
        },
      ],
      async () => "completed",
    );

    await nemesis.run(
      "experiment-two",
      [
        {
          proxyName: "ledgerlab-kafka",
          stream: "upstream",
          latencyMs: 200,
        },
      ],
      async () => "completed",
    );

    const stats = nemesis.getDurationStatistics();

    expect(stats.count).toBe(2);
    expect(stats.minMs).not.toBeNull();
    expect(stats.maxMs).not.toBeNull();
    expect(stats.meanMs).not.toBeNull();
    expect(stats.p50Ms).not.toBeNull();
    expect(stats.p95Ms).not.toBeNull();
    expect(stats.p99Ms).not.toBeNull();
  });

  it("records duration even when the experiment fails", async () => {
    await expect(
      nemesis.run(
        "failed-experiment",
        [
          {
            proxyName: "ledgerlab-postgres",
            stream: "downstream",
            latencyMs: 100,
          },
        ],
        async () => {
          throw new Error("Workload failed");
        },
      ),
    ).rejects.toThrow("Workload failed");

    expect(nemesis.getDurationStatistics().count).toBe(1);
  });

  it("records duration even when cleanup fails", async () => {
    cleanup.mockRejectedValueOnce(
      new Error("Cleanup failed"),
    );

    await expect(
      nemesis.run(
        "cleanup-failure",
        [
          {
            proxyName: "ledgerlab-postgres",
            stream: "downstream",
            latencyMs: 100,
          },
        ],
        async () => "completed",
      ),
    ).rejects.toThrow("Cleanup failed");

    expect(nemesis.getDurationStatistics().count).toBe(1);
  });

  it("resets experiment duration statistics", async () => {
    await nemesis.run(
      "experiment-one",
      [
        {
          proxyName: "ledgerlab-postgres",
          stream: "downstream",
          latencyMs: 100,
        },
      ],
      async () => "completed",
    );

    expect(nemesis.getDurationStatistics().count).toBe(1);

    nemesis.resetDurationStatistics();

    expect(nemesis.getDurationStatistics().count).toBe(0);
    expect(nemesis.getDurationStatistics().p95Ms).toBeNull();
  });
});
