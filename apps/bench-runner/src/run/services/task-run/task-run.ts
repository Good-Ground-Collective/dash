export interface TaskRun {
  /** Runs one task from its `start` line to its `result` line and returns the exit code. */
  run(): Promise<number>;
}
