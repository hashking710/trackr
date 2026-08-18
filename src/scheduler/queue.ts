function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface StaggerOptions {
  minDelayMs: number;
  maxDelayMs: number;
}

/**
 * Runs enqueued tasks one at a time with a randomized delay between each,
 * so a batch of due packages doesn't all get requested in the same second.
 */
export class StaggeredQueue {
  private queue: Array<() => Promise<void>> = [];
  private running = false;

  constructor(private opts: StaggerOptions) {}

  enqueue(task: () => Promise<void>): void {
    this.queue.push(task);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    while (this.queue.length > 0) {
      const task = this.queue.shift()!;
      try {
        await task();
      } catch (err) {
        console.error("[queue] task failed:", err);
      }
      if (this.queue.length > 0) {
        const delay = this.opts.minDelayMs + Math.random() * (this.opts.maxDelayMs - this.opts.minDelayMs);
        await sleep(delay);
      }
    }
    this.running = false;
  }
}
