/** A base e2e port that cannot be shifted safely because it is outside the registered, non-ephemeral port range. */
export class E2ePortOutOfRangeError extends Error {
  override name = 'E2ePortOutOfRangeError';
  readonly port: number;

  constructor(port: number) {
    super(
      `Base e2e port ${port} must be between 1024 and 49151 so a shifted copy stays outside the ephemeral range`,
    );
    this.port = port;
  }
}
