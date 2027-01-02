export class SessionEndedError extends Error {
  override readonly name = 'SessionEndedError';

  constructor() {
    super('The session ended before the turn did');
  }
}

export class BenchNotInstalledError extends Error {
  override readonly name = 'BenchNotInstalledError';

  constructor() {
    super('The isolated Claude Code is not installed');
  }
}
