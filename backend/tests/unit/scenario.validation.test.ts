
import { describe, expect, it } from "vitest";

import { buildScenarioGraph } from "../../src/failure-lab/scenario.graph";
import {
  detectScenarioCycle,
  topologicalSort,
} from "../../src/failure-lab/scenario.validation";

import type { ScenarioDefinition } from "../../src/failure-lab/scenario.types";

describe("Scenario dependency graph", () => {
  it("builds adjacency lists and indegrees correctly", () => {
    const scenario: ScenarioDefinition = {
      id: "test-scenario",
      name: "Test Scenario",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: ["A"] },
        { id: "C", dependsOn: ["A"] },
        { id: "D", dependsOn: ["B", "C"] },
      ],
    };

    const graph = buildScenarioGraph(scenario);

    expect([...graph.adjacencyList.get("A")!]).toEqual(
      expect.arrayContaining(["B", "C"]),
    );

    expect(graph.inDegree.get("A")).toBe(0);
    expect(graph.inDegree.get("B")).toBe(1);
    expect(graph.inDegree.get("C")).toBe(1);
    expect(graph.inDegree.get("D")).toBe(2);
  });

  it("rejects duplicate step IDs", () => {
    const scenario: ScenarioDefinition = {
      id: "duplicate-test",
      name: "Duplicate Test",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "A", dependsOn: [] },
      ],
    };

    expect(() => buildScenarioGraph(scenario))
      .toThrow("Duplicate step ID: A");
  });

  it("rejects missing dependencies", () => {
    const scenario: ScenarioDefinition = {
      id: "missing-test",
      name: "Missing Dependency Test",
      steps: [
        { id: "A", dependsOn: ["UNKNOWN"] },
      ],
    };

    expect(() => buildScenarioGraph(scenario))
      .toThrow('Unknown dependency "UNKNOWN"');
  });

  it("rejects self-dependencies", () => {
    const scenario: ScenarioDefinition = {
      id: "self-test",
      name: "Self Dependency Test",
      steps: [
        { id: "A", dependsOn: ["A"] },
      ],
    };

    expect(() => buildScenarioGraph(scenario))
      .toThrow("Step cannot depend on itself: A");
  });

  it("rejects duplicate dependencies", () => {
    const scenario: ScenarioDefinition = {
      id: "duplicate-dependency-test",
      name: "Duplicate Dependency Test",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: ["A", "A"] },
      ],
    };

    expect(() => buildScenarioGraph(scenario))
      .toThrow("Duplicate dependencies found in step: B");
  });

  it("rejects empty scenario and step IDs", () => {
    expect(() => buildScenarioGraph({
      id: "",
      name: "Invalid",
      steps: [],
    })).toThrow("Scenario ID cannot be empty");

    expect(() => buildScenarioGraph({
      id: "valid",
      name: "Valid",
      steps: [{ id: " ", dependsOn: [] }],
    })).toThrow("Step ID cannot be empty");
  });
});

describe("Scenario cycle detection using DFS", () => {
  it("detects a dependency cycle", () => {
    const graph = buildScenarioGraph({
      id: "cycle-test",
      name: "Cycle Test",
      steps: [
        { id: "A", dependsOn: ["C"] },
        { id: "B", dependsOn: ["A"] },
        { id: "C", dependsOn: ["B"] },
      ],
    });

    expect(detectScenarioCycle(graph)).toBe(true);
  });

  it("returns false for a valid DAG", () => {
    const graph = buildScenarioGraph({
      id: "valid-test",
      name: "Valid DAG",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: ["A"] },
        { id: "C", dependsOn: ["A"] },
        { id: "D", dependsOn: ["B", "C"] },
      ],
    });

    expect(detectScenarioCycle(graph)).toBe(false);
  });

  it("detects cycles in disconnected components", () => {
    const graph = buildScenarioGraph({
      id: "disconnected-cycle",
      name: "Disconnected Cycle",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: ["C"] },
        { id: "C", dependsOn: ["B"] },
      ],
    });

    expect(detectScenarioCycle(graph)).toBe(true);
  });
});

describe("Scenario topological sorting using Kahn's algorithm", () => {
  it("returns a valid execution order", () => {
    const graph = buildScenarioGraph({
      id: "sort-test",
      name: "Sorting Test",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: ["A"] },
        { id: "C", dependsOn: ["A"] },
        { id: "D", dependsOn: ["B", "C"] },
      ],
    });

    const order = topologicalSort(graph);
    const positions = new Map(
      order.map((stepId, index) => [stepId, index]),
    );

    expect(order).toHaveLength(4);
    expect(positions.get("A")!).toBeLessThan(positions.get("B")!);
    expect(positions.get("A")!).toBeLessThan(positions.get("C")!);
    expect(positions.get("B")!).toBeLessThan(positions.get("D")!);
    expect(positions.get("C")!).toBeLessThan(positions.get("D")!);
  });

  it("handles independent steps", () => {
    const graph = buildScenarioGraph({
      id: "independent-test",
      name: "Independent Steps",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: [] },
        { id: "C", dependsOn: [] },
      ],
    });

    expect(topologicalSort(graph)).toHaveLength(3);
  });

  it("handles an empty scenario", () => {
    const graph = buildScenarioGraph({
      id: "empty-test",
      name: "Empty Scenario",
      steps: [],
    });

    expect(topologicalSort(graph)).toEqual([]);
    expect(detectScenarioCycle(graph)).toBe(false);
  });

  it("rejects cyclic graphs", () => {
    const graph = buildScenarioGraph({
      id: "cyclic-sort",
      name: "Cyclic Scenario",
      steps: [
        { id: "A", dependsOn: ["C"] },
        { id: "B", dependsOn: ["A"] },
        { id: "C", dependsOn: ["B"] },
      ],
    });

    expect(() => topologicalSort(graph))
      .toThrow("dependency cycle detected");
  });

  it("does not mutate the original indegree map", () => {
    const graph = buildScenarioGraph({
      id: "immutability-test",
      name: "Immutability Test",
      steps: [
        { id: "A", dependsOn: [] },
        { id: "B", dependsOn: ["A"] },
      ],
    });

    const originalIndegree = new Map(graph.inDegree);

    topologicalSort(graph);

    expect(graph.inDegree).toEqual(originalIndegree);
  });
});
