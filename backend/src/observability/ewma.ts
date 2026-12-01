
export class EWMA {
  private currentValue: number | null = null;

  constructor(private readonly alpha: number) {
    if (
      !Number.isFinite(alpha) ||
      alpha <= 0 ||
      alpha > 1
    ) {
      throw new Error("Alpha must be between 0 and 1");
    }
  }

  update(value: number): number {
    if (!Number.isFinite(value)) {
      throw new Error("EWMA value must be finite");
    }

    if (this.currentValue === null) {
      this.currentValue = value;
    } else {
      this.currentValue =
        this.alpha * value +
        (1 - this.alpha) * this.currentValue;
    }

    return this.currentValue;
  }

  get value(): number | null {
    return this.currentValue;
  }

  reset(): void {
    this.currentValue = null;
  }
}
