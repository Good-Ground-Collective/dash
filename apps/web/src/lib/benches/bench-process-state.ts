import type { BenchProcess } from '#lib/api/benches/bench-state-contracts.ts';

/** Whether a watched process is running, and how the pages word it. `instances` is what the bench counted, so it alone decides. */
export class BenchProcessState {
  static isRunning(process: Pick<BenchProcess, 'instances'>): boolean {
    return process.instances > 0;
  }

  /** “Running”, “Running ×2” or “Not running”. */
  static label(process: Pick<BenchProcess, 'instances'>): string {
    if (!BenchProcessState.isRunning(process)) return 'Not running';
    return process.instances > 1 ? `Running ×${process.instances}` : 'Running';
  }
}
