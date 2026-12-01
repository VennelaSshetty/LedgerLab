import { describe, expect, it } from "vitest";

import { ZScore } from "../../src/observability/z-score";

describe("ZScore", () => {
  it("requires at least two baseline values", () => {
    const detector = new ZScore();

    expect(detector.calculate(100, [])).toBeNull();
    expect(detector.calculate(100, [90])).toBeNull();
  });

  it("calculates the score against the baseline", () => {
    const detector = new ZScore();

    expect(detector.calculate(20, [10, 10, 10])).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("does not flag a value within the threshold", () => {
  const detector = new ZScore(3);

  expect(detector.isAnomaly(11, [9, 10, 11])).toBe(false);
});

  it("flags an unusually high value", () => {
    const detector = new ZScore(3);

    expect(detector.isAnomaly(20, [10, 11, 9, 10, 10])).toBe(true);
  });

  it("flags an unusually low value", () => {
    const detector = new ZScore(3);

    expect(detector.isAnomaly(0, [10, 11, 9, 10, 10])).toBe(true);
  });

  it("does not flag a value equal to a constant baseline", () => {
    const detector = new ZScore();

    expect(detector.isAnomaly(10, [10, 10, 10])).toBe(false);
  });

  it("rejects an invalid threshold", () => {
    expect(() => new ZScore(0)).toThrow();
    expect(() => new ZScore(-1)).toThrow();
  });

  it("rejects non-finite values", () => {
    const detector = new ZScore();

    expect(() => detector.calculate(Number.NaN, [1, 2])).toThrow();
    expect(() => detector.calculate(10, [1, Infinity])).toThrow();
  });
});