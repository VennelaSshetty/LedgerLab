
import { describe, expect, it } from "vitest";

import { EWMA } from "../../src/observability/ewma";

describe("EWMA", () => {
  it("starts without a value", () => {
    const ewma = new EWMA(0.5);

    expect(ewma.value).toBeNull();
  });

  it("uses the first measurement as its initial value", () => {
    const ewma = new EWMA(0.5);

    expect(ewma.update(100)).toBe(100);
  });

  it("gives more weight to recent measurements", () => {
    const ewma = new EWMA(0.5);

    ewma.update(100);

    expect(ewma.update(200)).toBe(150);
    expect(ewma.update(300)).toBe(225);
  });

  it("reacts faster with a higher alpha", () => {
    const slow = new EWMA(0.2);
    const fast = new EWMA(0.8);

    slow.update(100);
    fast.update(100);

    expect(fast.update(200)).toBeGreaterThan(
      slow.update(200),
    );
  });

  it("resets its moving average", () => {
    const ewma = new EWMA(0.5);

    ewma.update(100);
    ewma.reset();

    expect(ewma.value).toBeNull();
    expect(ewma.update(50)).toBe(50);
  });

  it("rejects invalid alpha", () => {
    expect(() => new EWMA(0)).toThrow();
    expect(() => new EWMA(1.1)).toThrow();
  });

  it("rejects non-finite measurements", () => {
    const ewma = new EWMA(0.5);

    expect(() => ewma.update(Number.NaN)).toThrow();
    expect(() => ewma.update(Infinity)).toThrow();
  });
});
