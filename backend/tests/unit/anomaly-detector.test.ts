import { describe, expect, it } from "vitest";

import { AnomalyDetector } from "../../src/observability/anomaly-detector";

describe("AnomalyDetector", () => {
  it("waits for enough baseline samples", () => {
    const detector = new AnomalyDetector(10, 0.2, 3, 5);

    for (let i = 0; i < 4; i++) {
      expect(detector.observe(100).isAnomaly).toBe(false);
    }

    expect(detector.observe(100).zScore).toBeNull();
  });

  it("detects an unusually high measurement", () => {
    const detector = new AnomalyDetector(30, 0.2, 3, 5);

    for (let i = 0; i < 10; i++) {
      detector.observe(100);
    }

    const result = detector.observe(200);

    expect(result.isAnomaly).toBe(true);
    expect(result.zScore).not.toBeNull();
  });

  it("detects an unusually low measurement", () => {
    const detector = new AnomalyDetector(30, 0.2, 3, 5);

    for (let i = 0; i < 10; i++) {
      detector.observe(100);
    }

    expect(detector.observe(0).isAnomaly).toBe(true);
  });

  it("updates its moving average", () => {
    const detector = new AnomalyDetector(10, 0.5, 3, 5);

    expect(detector.observe(100).movingAverage).toBe(100);
    expect(detector.observe(200).movingAverage).toBe(150);
  });

  it("maintains a bounded rolling baseline", () => {
    const detector = new AnomalyDetector(3, 0.2, 3, 2);

    detector.observe(10);
    detector.observe(20);
    detector.observe(30);
    detector.observe(40);

    expect(detector.sampleCount).toBe(3);
  });

  it("resets its state", () => {
    const detector = new AnomalyDetector(10, 0.2, 3, 5);

    detector.observe(100);
    detector.observe(100);
    detector.reset();

    expect(detector.sampleCount).toBe(0);
    expect(detector.observe(50).zScore).toBeNull();
    expect(detector.observe(50).movingAverage).toBe(50);
  });

  it("rejects invalid measurements", () => {
    const detector = new AnomalyDetector();

    expect(() => detector.observe(Number.NaN)).toThrow();
  });

  it("rejects invalid minimum sample configuration", () => {
    expect(() => new AnomalyDetector(10, 0.2, 3, 1)).toThrow();
    expect(() => new AnomalyDetector(10, 0.2, 3, 11)).toThrow();
  });
});