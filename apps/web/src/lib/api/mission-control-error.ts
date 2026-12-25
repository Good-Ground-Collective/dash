/** The errors raised with no reason given. A registry rather than a field, so errors keep comparing equal by what they say. */
const unexplained = new WeakSet<Error>();

/** Mission Control refused with a non-2xx status, or answered 2xx with a body that isn't JSON. `code` is Mission Control's error code, or `UNKNOWN`. */
export class MissionControlError extends Error {
  override name = 'MissionControlError';
  readonly status: number;
  readonly code: string;

  constructor(props: {
    path: string;
    status: number;
    code?: string | undefined;
    message?: string | undefined;
  }) {
    super(
      props.message ??
        `Mission Control answered ${props.path} with ${props.status}`,
    );
    this.status = props.status;
    this.code = props.code ?? 'UNKNOWN';
    if (props.message === undefined) unexplained.add(this);
  }

  /** The reason as given, absent when `message` is only the technical fallback. */
  get serverMessage(): string | undefined {
    return unexplained.has(this) ? undefined : this.message;
  }
}
