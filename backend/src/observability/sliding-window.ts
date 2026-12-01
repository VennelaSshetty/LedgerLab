
export class SlidingWindow {
  private readonly buffer: number[];
  private nextIndex = 0;
  private currentSize = 0;

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new Error("Window capacity must be a positive integer");
    }

    this.buffer = new Array<number>(capacity);
  }

  add(value: number): void {
    if (!Number.isFinite(value)) {
      throw new Error("Window value must be a finite number");
    }

    this.buffer[this.nextIndex] = value;
    this.nextIndex = (this.nextIndex + 1) % this.capacity;

    if (this.currentSize < this.capacity) {
      this.currentSize++;
    }
  }

  get size(): number {
    return this.currentSize;
  }

  get values(): number[] {
    if (this.currentSize < this.capacity) {
      return this.buffer.slice(0, this.currentSize);
    }

    return [
      ...this.buffer.slice(this.nextIndex),
      ...this.buffer.slice(0, this.nextIndex),
    ];
  }

  get average(): number | null {
    if (this.currentSize === 0) {
      return null;
    }

    const total = this.values.reduce(
      (sum, value) => sum + value,
      0,
    );

    return total / this.currentSize;
  }

  clear(): void {
  this.nextIndex = 0;
  this.currentSize = 0;
  this.buffer.fill(0);
}
}
