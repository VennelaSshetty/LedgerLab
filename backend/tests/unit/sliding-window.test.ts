
import { describe, expect, it } from "vitest";

import { SlidingWindow } from "../../src/observability/sliding-window";

describe("SlidingWindow", () => {
  it("starts empty", () => {
    const window = new SlidingWindow(3);

    expect(window.size).toBe(0);
    expect(window.values).toEqual([]);
    expect(window.average).toBeNull();
  });

  it("stores measurements up to capacity", () => {
    const window = new SlidingWindow(3);

    window.add(10);
    window.add(20);
    window.add(30);

    expect(window.values).toEqual([10, 20, 30]);
    expect(window.average).toBe(20);
  });

  it("removes the oldest measurement when full", () => {
    const window = new SlidingWindow(3);

    window.add(10);
    window.add(20);
    window.add(30);
    window.add(40);

    expect(window.values).toEqual([20, 30, 40]);
    expect(window.average).toBe(30);
    expect(window.size).toBe(3);
  });

  it("maintains chronological order after multiple rotations", () => {
    const window = new SlidingWindow(3);

    [10, 20, 30, 40, 50, 60].forEach((value) => {
      window.add(value);
    });

    expect(window.values).toEqual([40, 50, 60]);
  });

  it("rejects invalid capacity", () => {
    expect(() => new SlidingWindow(0)).toThrow();
    expect(() => new SlidingWindow(-1)).toThrow();
    expect(() => new SlidingWindow(1.5)).toThrow();
  });

  it("rejects non-finite measurements", () => {
    const window = new SlidingWindow(3);

    expect(() => window.add(Number.NaN)).toThrow();
    expect(() => window.add(Infinity)).toThrow();
  });
});
