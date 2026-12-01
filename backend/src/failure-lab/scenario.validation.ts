
import type { ScenarioGraph } from "./scenario.types";

enum VisitState {
  WHITE,
  GRAY,
  BLACK,
}

export function detectScenarioCycle(
  graph: ScenarioGraph,
): boolean {
  const state = new Map<string, VisitState>();

  // Initially, every node is WHITE.
  for (const stepId of graph.adjacencyList.keys()) {
    state.set(stepId, VisitState.WHITE);
  }

  function dfs(stepId: string): boolean {
    state.set(stepId, VisitState.GRAY);

    const neighbors =
      graph.adjacencyList.get(stepId) ?? new Set<string>();

    for (const neighbor of neighbors) {
      const neighborState = state.get(neighbor);

      // Back edge: a cycle exists.
      if (neighborState === VisitState.GRAY) {
        return true;
      }

      // Explore unvisited nodes.
      if (
        neighborState === VisitState.WHITE &&
        dfs(neighbor)
      ) {
        return true;
      }
    }

    // All descendants have been explored.
    state.set(stepId, VisitState.BLACK);

    return false;
  }

  // Visit every disconnected component.
  for (const stepId of graph.adjacencyList.keys()) {
    if (
      state.get(stepId) === VisitState.WHITE &&
      dfs(stepId)
    ) {
      return true;
    }
  }

  return false;
}


export function topologicalSort(
  graph: ScenarioGraph,
): string[] {
  // Work on a copy because we must not mutate
  // the original graph's indegree values.
  const inDegree = new Map(graph.inDegree);

  // Queue containing nodes with no prerequisites.
  const queue: string[] = [];

  for (const [stepId, degree] of inDegree) {
    if (degree === 0) {
      queue.push(stepId);
    }
  }

  const executionOrder: string[] = [];
  let head = 0;

  // Process nodes using a queue.
  while (head < queue.length) {
    const current = queue[head++];
    executionOrder.push(current);

    const neighbors =
      graph.adjacencyList.get(current) ?? new Set<string>();

    for (const neighbor of neighbors) {
      const remainingDegree =
        inDegree.get(neighbor)! - 1;

      inDegree.set(neighbor, remainingDegree);

      if (remainingDegree === 0) {
        queue.push(neighbor);
      }
    }
  }

  // If some nodes were not processed,
  // the graph contains a cycle.
  if (executionOrder.length !== graph.adjacencyList.size) {
    throw new Error(
      "Cannot execute scenario: dependency cycle detected",
    );
  }

  return executionOrder;
}
