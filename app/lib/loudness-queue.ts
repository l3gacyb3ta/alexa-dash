import type { LoudnessSample } from '@/app/lib/loudness';

/**
 * The panel's outbound buffer. Extracted from the component so the cap can be
 * enforced on every path and tested — the previous version capped only in the
 * retry branch, so a stalled POST let the buffer grow without limit for as long
 * as the request hung.
 *
 * When full, the OLDEST windows are dropped: after an outage, recent readings
 * are worth more than a gap-free record of the outage itself.
 */
export class SampleQueue {
  private items: LoudnessSample[] = [];
  private dropped = 0;
  private readonly cap: number;

  // Explicit assignment rather than a parameter property, so the module can be
  // run directly under node's type stripping in a test.
  constructor(cap: number) {
    this.cap = cap;
  }

  get size(): number {
    return this.items.length;
  }

  /** Windows discarded to stay under the cap, over the queue's lifetime. */
  get droppedTotal(): number {
    return this.dropped;
  }

  push(sample: LoudnessSample): void {
    this.items.push(sample);
    this.trim();
  }

  /** Hand the whole buffer to a sender. The queue is left empty. */
  take(): LoudnessSample[] {
    const batch = this.items;
    this.items = [];
    return batch;
  }

  /**
   * Return an unsent batch to the front. Concatenation rather than
   * `unshift(...batch)`: spreading a large batch as arguments risks a stack
   * overflow exactly when the queue is at its biggest.
   */
  requeue(batch: LoudnessSample[]): void {
    this.items = batch.concat(this.items);
    this.trim();
  }

  clear(): void {
    this.items = [];
  }

  /** Read-only view, for the unload beacon. */
  snapshot(): readonly LoudnessSample[] {
    return this.items;
  }

  private trim(): void {
    const excess = this.items.length - this.cap;
    if (excess > 0) {
      this.items.splice(0, excess);
      this.dropped += excess;
    }
  }
}
