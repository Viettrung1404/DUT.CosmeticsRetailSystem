export class RolloutHealth {
  private bucket = -1;
  private durations: number[] = [];
  private errors = 0;
  private previousSlow = false;
  private stopped = false;
  stop() {
    this.stopped = true;
  }
  get disabled() {
    return this.stopped;
  }
  record(ms: number, failed: boolean, now = Date.now()) {
    const window = Math.floor(now / 300000);
    if (this.bucket !== window) {
      if (this.durations.length >= 30) {
        this.durations.sort((a, b) => a - b);
        const p95 = this.durations[Math.ceil(this.durations.length * 0.95) - 1];
        const threshold = process.env.SEARCH_RERANK_ENABLED === 'true' ? 2000 : 1200;
        const slow = p95 > threshold;
        if (slow && this.previousSlow && window === this.bucket + 1) this.stopped = true;
        this.previousSlow = slow;
      } else this.previousSlow = false;
      this.durations = [];
      this.errors = 0;
      this.bucket = window;
    }
    this.durations.push(ms);
    if (failed) this.errors++;
    const baseline = Number(process.env.SEARCH_BASELINE_ERROR_RATE || 0);
    if (
      this.errors / this.durations.length >
      (baseline >= 0 && baseline <= 1 ? baseline : 0) + 0.01
    )
      this.stop();
  }
}
