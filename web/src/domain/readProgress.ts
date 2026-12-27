export interface ReadProgress {
  pass: number;
  done: number;
  total: number;
  passPercent: number;
  overallPercent: number;
  averageBytesPerSecond: number;
}

/** Tracks each full-chip pass separately while the bar covers both reads. */
export class ReadProgressMeter {
  private currentPass = 0;
  private passStartedAt = 0;

  constructor(private readonly now: () => number = () => performance.now()) {}

  sample(pass: number, done: number, total: number): ReadProgress {
    if (pass !== 1 && pass !== 2 || total <= 0 || done < 0 || done > total)
      throw new Error('Invalid programmer read progress.');
    const time = this.now();
    if (pass !== this.currentPass) {
      this.currentPass = pass;
      this.passStartedAt = time;
    }
    const elapsedSeconds = Math.max((time - this.passStartedAt) / 1000, 0.001);
    return {
      pass,
      done,
      total,
      passPercent: Math.round(done / total * 100),
      overallPercent: Math.round(((pass - 1) * total + done) / (2 * total) * 100),
      averageBytesPerSecond: done === 0 ? 0 : done / elapsedSeconds
    };
  }
}

export function formatReadSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—';
  const unit = bytesPerSecond >= 1048576 ? 'MiB/s' : 'KiB/s';
  const divisor = unit === 'MiB/s' ? 1048576 : 1024;
  return `${(bytesPerSecond / divisor).toFixed(1)} ${unit}`;
}
