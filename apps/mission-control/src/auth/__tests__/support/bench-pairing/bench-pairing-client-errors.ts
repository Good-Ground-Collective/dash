/** Mission Control refused the pairing, answering in the OAuth device flow's error shape. `reason` is its error code, such as `access_denied` or `expired_token`. */
export class BenchPairingRefusedError extends Error {
  override name = 'BenchPairingRefusedError';
  readonly reason: string;

  constructor(props: { reason: string; description: string }) {
    super(`Pairing refused (${props.reason}): ${props.description}`);
    this.reason = props.reason;
  }
}

export class BenchPairingAnswerError extends Error {
  override name = 'BenchPairingAnswerError';

  constructor(props: { path: string; status: number }) {
    super(
      `Mission Control answered ${props.path} with ${props.status} and a body that is not a pairing answer`,
    );
  }
}
