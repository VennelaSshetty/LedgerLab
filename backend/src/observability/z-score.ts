export class ZScore {
  constructor(private readonly threshold = 3) {
    if (!Number.isFinite(threshold) || threshold <= 0) {
      throw new Error("Threshold must be positive");
    }
  }

  calculate(value: number, baseline: number[]): number | null {
    if (!Number.isFinite(value)) {
      throw new Error("Value must be finite");
    }

    if (baseline.some((item) => !Number.isFinite(item))) {
      throw new Error("Baseline values must be finite");
    }

    if (baseline.length < 2) {
      return null;
    }

    const mean =
      baseline.reduce((sum, item) => sum + item, 0) /
      baseline.length;

    const variance =
      baseline.reduce(
        (sum, item) => sum + (item - mean) ** 2,
        0,
      ) / baseline.length;

    const standardDeviation = Math.sqrt(variance);

    if (standardDeviation === 0) {
      return value === mean ? 0 : Number.POSITIVE_INFINITY;
    }

    return (value - mean) / standardDeviation;
  }

  isAnomaly(value: number, baseline: number[]): boolean {
    const score = this.calculate(value, baseline);

    return score !== null && Math.abs(score) >= this.threshold;
  }
}