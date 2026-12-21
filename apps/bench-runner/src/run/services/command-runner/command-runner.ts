export interface CommandRunner {
  /** Runs a command and resolves with what it printed on stdout. */
  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<string>;
}
