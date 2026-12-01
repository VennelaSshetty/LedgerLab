
import { describe, expect, it } from "vitest";
import { createScenarioExecutionPlan } from "../../src/failure-lab/scenario.engine";

describe("Scenario Engine", () => {
  it("creates a valid execution plan", () => {
    const plan = createScenarioExecutionPlan({
      id: "database-latency",
      name: "Database Latency",
      steps: [
        { id: "start", dependsOn: [] },
        { id: "inject-fault", dependsOn: ["start"] },
        { id: "run-workload", dependsOn: ["inject-fault"] },
        { id: "verify", dependsOn: ["run-workload"] },
      ],
    });

    expect(plan.scenarioId).toBe("database-latency");
    expect(plan.totalSteps).toBe(4);
    expect(plan.totalDependencies).toBe(3);
    expect(plan.executionOrder).toEqual([
      "start",
      "inject-fault",
      "run-workload",
      "verify",
    ]);
  });

  it("rejects scenarios containing cycles", () => {
    expect(() =>
      createScenarioExecutionPlan({
        id: "cyclic",
        name: "Cyclic Scenario",
        steps: [
          { id: "A", dependsOn: ["C"] },
          { id: "B", dependsOn: ["A"] },
          { id: "C", dependsOn: ["B"] },
        ],
      }),
    ).toThrow('Scenario "cyclic" contains a dependency cycle');
  });

  it("rejects unknown dependencies", () => {
    expect(() =>
      createScenarioExecutionPlan({
        id: "invalid",
        name: "Invalid Scenario",
        steps: [
          { id: "A", dependsOn: ["missing"] },
        ],
      }),
    ).toThrow('Unknown dependency "missing"');
  });

  it("supports independent steps", () => {
    const plan = createScenarioExecutionPlan({
      id: "independent",
      name: "Independent Steps",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: [] },
      ],
    });

    expect(plan.executionOrder).toHaveLength(2);
    expect(plan.totalDependencies).toBe(0);
  });

  it("supports an empty scenario", () => {
    const plan = createScenarioExecutionPlan({
      id: "empty",
      name: "Empty Scenario",
      steps: [],
    });

    expect(plan.executionOrder).toEqual([]);
    expect(plan.totalSteps).toBe(0);
    expect(plan.totalDependencies).toBe(0);
  });
});
