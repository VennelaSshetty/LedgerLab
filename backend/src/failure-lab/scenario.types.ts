
/**
 * A single operation within a failure scenario.
 *
 * dependsOn contains the IDs of steps that must
 * complete before this step can execute.
 */
export interface ScenarioStep {
  readonly id: string;
  readonly dependsOn: readonly string[];
}

/**
 * A complete failure scenario containing
 * dependency-aware steps.
 */
export interface ScenarioDefinition {
  readonly id: string;
  readonly name: string;
  readonly steps: readonly ScenarioStep[];
}

/**
 * Internal graph representation.
 *
 * adjacencyList:
 *   prerequisite step -> steps that depend on it
 *
 * inDegree:
 *   number of prerequisites remaining for each step
 */
export interface ScenarioGraph {
  readonly adjacencyList: ReadonlyMap<
    string,
    ReadonlySet<string>
  >;

  readonly inDegree: ReadonlyMap<string, number>;
}
