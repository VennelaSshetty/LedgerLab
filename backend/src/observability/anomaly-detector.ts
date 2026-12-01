import { EWMA } from "./ewma";
import { SlidingWindow } from "./sliding-window";
import { ZScore } from "./z-score";

export interface AnomalyResult {
  value: number;
  movingAverage: number;
  zScore: number | null;
  isAnomaly: boolean;
}

export class AnomalyDetector {
  private readonly window: SlidingWindow;
  private readonly ewma: EWMA;
  private readonly zScore: ZScore;

  constructor(
    private readonly capacity = 30,
    alpha = 0.2,
    private readonly threshold = 3,
    private readonly minimumSamples = 10,
  ) {
    if (
      !Number.isInteger(minimumSamples) ||
      minimumSamples < 2 ||
      minimumSamples > capacity
    ) {
      throw new Error(
        "Minimum samples must be between 2 and window capacity",
      );
    }

    this.window = new SlidingWindow(capacity);
    this.ewma = new EWMA(alpha);
    this.zScore = new ZScore(threshold);
  }

  observe(value: number): AnomalyResult {
    if (!Number.isFinite(value)) {
      throw new Error("Measurement must be finite");
    }

    const baseline = this.window.values;

    const score =
      baseline.length >= this.minimumSamples
        ? this.zScore.calculate(value, baseline)
        : null;

    const movingAverage = this.ewma.update(value);

    const isAnomaly =
      score !== null && Math.abs(score) >= this.threshold;

    this.window.add(value);

    return {
      value,
      movingAverage,
      zScore: score,
      isAnomaly,
    };
  }

  get sampleCount(): number {
    return this.window.size;
  }

  reset(): void {
  this.window.clear();
  this.ewma.reset();
}
}