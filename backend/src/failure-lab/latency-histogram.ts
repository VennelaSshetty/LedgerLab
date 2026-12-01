export interface LatencyHistogramOptions {
  readonly relativePrecision?: number;
  readonly maxTrackableValueMs?: number;
}

export interface LatencyStatistics {
  readonly count: number;
  readonly minMs: number | null;
  readonly maxMs: number | null;
  readonly meanMs: number | null;
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
  readonly p99Ms: number | null;
}

export class LatencyHistogram {
  private readonly relativePrecision: number;
  private readonly maxTrackableValueMs: number;
  private readonly logBase: number;

  private buckets: number[] = [];

  private count = 0;
  private minMs = Number.POSITIVE_INFINITY;
  private maxMs = 0;
  private totalMs = 0;

  constructor(options: LatencyHistogramOptions = {}) {
    this.relativePrecision = options.relativePrecision ?? 0.01;
    this.maxTrackableValueMs =
      options.maxTrackableValueMs ?? 3_600_000;

    if (
      !Number.isFinite(this.relativePrecision) ||
      this.relativePrecision <= 0 ||
      this.relativePrecision >= 1
    ) {
      throw new Error(
        "Relative precision must be between 0 and 1",
      );
    }

    if (
      !Number.isFinite(this.maxTrackableValueMs) ||
      this.maxTrackableValueMs <= 0
    ) {
      throw new Error(
        "Maximum trackable latency must be positive",
      );
    }

    this.logBase = Math.log1p(this.relativePrecision);
  }

  /**
   * Maps a latency value to its logarithmic bucket.
   */
  private getBucketIndex(valueMs: number): number {
    return Math.floor(
      Math.log1p(valueMs) / this.logBase,
    );
  }

  /**
   * Records one latency sample.
   *
   * Time complexity: O(1)
   */
  record(valueMs: number): void {
    if (!Number.isFinite(valueMs) || valueMs < 0) {
      throw new Error(
        "Latency must be a finite non-negative number",
      );
    }

    if (valueMs > this.maxTrackableValueMs) {
      throw new Error(
        `Latency exceeds maximum trackable value of ${this.maxTrackableValueMs} ms`,
      );
    }

    const bucketIndex = this.getBucketIndex(valueMs);

    this.buckets[bucketIndex] =
      (this.buckets[bucketIndex] ?? 0) + 1;

    this.count++;
    this.totalMs += valueMs;

    this.minMs = Math.min(this.minMs, valueMs);
    this.maxMs = Math.max(this.maxMs, valueMs);
  }

  /**
   * Calculates a percentile using the nearest-rank method.
   *
   * Time complexity: O(B), where B is the number of buckets.
   *
   * Returns the lower boundary of the selected bucket,
   * so the result is an approximation.
   */
  getPercentile(percentile: number): number | null {
    if (
      !Number.isFinite(percentile) ||
      percentile < 0 ||
      percentile > 100
    ) {
      throw new Error(
        "Percentile must be between 0 and 100",
      );
    }

    if (this.count === 0) {
      return null;
    }

    const targetRank = Math.max(
      1,
      Math.ceil((percentile / 100) * this.count),
    );

    let cumulativeCount = 0;

    for (
      let bucketIndex = 0;
      bucketIndex < this.buckets.length;
      bucketIndex++
    ) {
      const bucketCount = this.buckets[bucketIndex] ?? 0;

      cumulativeCount += bucketCount;

      if (cumulativeCount >= targetRank) {
        return Math.expm1(
          bucketIndex * this.logBase,
        );
      }
    }

    return null;
  }

  /**
   * Returns a snapshot of all latency statistics.
   */
  getStatistics(): LatencyStatistics {
    if (this.count === 0) {
      return {
        count: 0,
        minMs: null,
        maxMs: null,
        meanMs: null,
        p50Ms: null,
        p95Ms: null,
        p99Ms: null,
      };
    }

    return {
      count: this.count,
      minMs: this.minMs,
      maxMs: this.maxMs,
      meanMs: this.totalMs / this.count,
      p50Ms: this.getPercentile(50),
      p95Ms: this.getPercentile(95),
      p99Ms: this.getPercentile(99),
    };
  }

  /**
   * Clears all recorded samples.
   *
   * Time complexity: O(1)
   */
  reset(): void {
    this.buckets = [];

    this.count = 0;
    this.minMs = Number.POSITIVE_INFINITY;
    this.maxMs = 0;
    this.totalMs = 0;
  }
}