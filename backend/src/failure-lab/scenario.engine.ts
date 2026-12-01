
import type { ScenarioDefinition } from "./scenario.types";
import { buildScenarioGraph } from "./scenario.graph";
import {
  detectScenarioCycle,
  topologicalSort,
} from "./scenario.validation";

export interface ScenarioExecutionPlan {
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly executionOrder: readonly string[];
  readonly totalSteps: number;
  readonly totalDependencies: number;
}

export function createScenarioExecutionPlan(
  scenario: ScenarioDefinition,
): ScenarioExecutionPlan {
  // 1. Build and validate the dependency graph.
  const graph = buildScenarioGraph(scenario);

  // 2. Detect cycles using DFS.
  if (detectScenarioCycle(graph)) {
    throw new Error(
      `Scenario "${scenario.id}" contains a dependency cycle`,
    );
  }

  // 3. Calculate execution order using Kahn's algorithm.
  const executionOrder = topologicalSort(graph);

  // 4. Count dependency edges.
  const totalDependencies = [...graph.inDegree.values()]
    .reduce((total, degree) => total + degree, 0);

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    executionOrder,
    totalSteps: scenario.steps.length,
    totalDependencies,
  };
}
