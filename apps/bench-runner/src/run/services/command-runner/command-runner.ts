export interface CommandRunOptions {
  cwd?: string;
  /** The most the command may print before the run fails; 1 MiB when absent. */
  maxBufferBytes?: number;
  /**
   * Resolves with stdout when the command exits non-zero on its own. A command that could not
   * start, was killed or printed too much still fails.
   */
  keepStdoutOnNonZeroExit?: boolean;
}

export interface CommandRunner {
  /** Runs a command and resolves with what it printed on stdout. */
  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
    options?: CommandRunOptions,
  ): Promise<string>;
}
