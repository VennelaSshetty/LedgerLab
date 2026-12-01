import { describe, expect, it } from "vitest";

import {
  LatencyHistogram,
} from "../../src/failure-lab/latency-histogram";

describe("LatencyHistogram", () => {
  it("starts with empty statistics", () => {
    const histogram = new LatencyHistogram();

    expect(histogram.getStatistics()).toEqual({
      count: 0,
      minMs: null,
      maxMs: null,
      meanMs: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
    });
  });

  it("records latency samples", () => {
    const histogram = new LatencyHistogram();

    histogram.record(10);
    histogram.record(20);
    histogram.record(30);

    const stats = histogram.getStatistics();

    expect(stats.count).toBe(3);
    expect(stats.minMs).toBe(10);
    expect(stats.maxMs).toBe(30);
    expect(stats.meanMs).toBe(20);
  });

  it("calculates percentile estimates", () => {
    const histogram = new LatencyHistogram();

    for (let value = 1; value <= 100; value++) {
      histogram.record(value);
    }

    const stats = histogram.getStatistics();

    expect(stats.p50Ms).toBeGreaterThan(0);
    expect(stats.p50Ms!).toBeLessThanOrEqual(50);

    expect(stats.p95Ms).toBeGreaterThan(0);
    expect(stats.p95Ms!).toBeLessThanOrEqual(95);

    expect(stats.p99Ms).toBeGreaterThan(0);
    expect(stats.p99Ms!).toBeLessThanOrEqual(99);
  });

  it("handles repeated identical values", () => {
    const histogram = new LatencyHistogram();

    for (let i = 0; i < 10; i++) {
      histogram.record(25);
    }

    const stats = histogram.getStatistics();

    expect(stats.count).toBe(10);
    expect(stats.minMs).toBe(25);
    expect(stats.maxMs).toBe(25);
    expect(stats.meanMs).toBe(25);
    expect(stats.p50Ms).toBeLessThanOrEqual(25);
  });

  it("handles zero latency", () => {
    const histogram = new LatencyHistogram();

    histogram.record(0);
    histogram.record(0);
    histogram.record(0);

    const stats = histogram.getStatistics();

    expect(stats.count).toBe(3);
    expect(stats.minMs).toBe(0);
    expect(stats.maxMs).toBe(0);
    expect(stats.meanMs).toBe(0);
    expect(stats.p50Ms).toBe(0);
  });

  it("rejects negative latency", () => {
    const histogram = new LatencyHistogram();

    expect(() => histogram.record(-1))
      .toThrow("finite non-negative");
  });

  it("rejects non-finite latency", () => {
    const histogram = new LatencyHistogram();

    expect(() => histogram.record(Number.NaN))
      .toThrow();

    expect(() => histogram.record(Number.POSITIVE_INFINITY))
      .toThrow();
  });

  it("rejects latency above the configured maximum", () => {
    const histogram = new LatencyHistogram({
      maxTrackableValueMs: 100,
    });

    expect(() => histogram.record(101))
      .toThrow("exceeds maximum trackable value");
  });

  it("rejects invalid percentile values", () => {
    const histogram = new LatencyHistogram();

    expect(() => histogram.getPercentile(-1))
      .toThrow();

    expect(() => histogram.getPercentile(101))
      .toThrow();
  });

  it("returns null percentiles when empty", () => {
    const histogram = new LatencyHistogram();

    expect(histogram.getPercentile(50)).toBeNull();
    expect(histogram.getPercentile(95)).toBeNull();
    expect(histogram.getPercentile(99)).toBeNull();
  });

  it("resets all recorded data", () => {
    const histogram = new LatencyHistogram();

    histogram.record(10);
    histogram.record(20);
    histogram.record(30);

    histogram.reset();

    expect(histogram.getStatistics()).toEqual({
      count: 0,
      minMs: null,
      maxMs: null,
      meanMs: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
    });
  });

  it("supports recording new samples after reset", () => {
    const histogram = new LatencyHistogram();

    histogram.record(100);
    histogram.reset();
    histogram.record(25);

    const stats = histogram.getStatistics();

    expect(stats.count).toBe(1);
    expect(stats.minMs).toBe(25);
    expect(stats.maxMs).toBe(25);
    expect(stats.meanMs).toBe(25);
  });

  it("validates histogram configuration", () => {
    expect(
      () => new LatencyHistogram({
        relativePrecision: 0,
      }),
    ).toThrow();

    expect(
      () => new LatencyHistogram({
        relativePrecision: 1,
      }),
    ).toThrow();

    expect(
      () => new LatencyHistogram({
        maxTrackableValueMs: 0,
      }),
    ).toThrow();
  });
});