
import type {
  ScenarioDefinition,
  ScenarioGraph,
} from "./scenario.types";

export function buildScenarioGraph(
  scenario: ScenarioDefinition,
): ScenarioGraph {
  if (!scenario.id.trim()) {
    throw new Error("Scenario ID cannot be empty");
  }

  if (!scenario.name.trim()) {
    throw new Error("Scenario name cannot be empty");
  }

  const adjacencyList = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  // Step 1: Register every step.
  for (const step of scenario.steps) {
    if (!step.id.trim()) {
      throw new Error("Step ID cannot be empty");
    }

    if (adjacencyList.has(step.id)) {
      throw new Error(`Duplicate step ID: ${step.id}`);
    }

    adjacencyList.set(step.id, new Set());
    inDegree.set(step.id, 0);
  }

  // Step 2: Validate and construct dependency edges.
  for (const step of scenario.steps) {
    const uniqueDependencies = new Set(step.dependsOn);

    if (uniqueDependencies.size !== step.dependsOn.length) {
      throw new Error(
        `Duplicate dependencies found in step: ${step.id}`,
      );
    }

    for (const dependencyId of step.dependsOn) {
      if (dependencyId === step.id) {
        throw new Error(
          `Step cannot depend on itself: ${step.id}`,
        );
      }

      const dependents = adjacencyList.get(dependencyId);

      if (!dependents) {
        throw new Error(
          `Unknown dependency "${dependencyId}" referenced by step "${step.id}"`,
        );
      }

      // Edge: prerequisite -> dependent.
      dependents.add(step.id);

      inDegree.set(
        step.id,
        inDegree.get(step.id)! + 1,
      );
    }
  }

  return {
    adjacencyList,
    inDegree,
  };
}
