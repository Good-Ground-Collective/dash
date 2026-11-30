import { APIError } from 'better-auth/api';

/** The same answer for a code nobody asked for and one another person claimed, so it never says whose it is. */
export class BenchPairingCodeUnknownError extends APIError {
  override name = 'BenchPairingCodeUnknownError';

  constructor() {
    super('NOT_FOUND', {
      code: 'BENCH_PAIRING_CODE_UNKNOWN',
      message:
        'No bench is waiting with that code. Check it against the one on the bench, or run pair there again.',
    });
  }
}

export class BenchPairingCodeExpiredError extends APIError {
  override name = 'BenchPairingCodeExpiredError';

  constructor() {
    super('GONE', {
      code: 'BENCH_PAIRING_CODE_EXPIRED',
      message: 'That code has expired. Run pair on the bench for a new one.',
    });
  }
}

export class BenchPairingAlreadyDecidedError extends APIError {
  override name = 'BenchPairingAlreadyDecidedError';

  constructor() {
    super('CONFLICT', {
      code: 'BENCH_PAIRING_ALREADY_DECIDED',
      message: 'That code was already approved or denied.',
    });
  }
}

/** Answers in the OAuth device flow's error shape, which the bench's daemon reads. */
export class BenchPairingClientRejectedError extends APIError {
  override name = 'BenchPairingClientRejectedError';

  constructor() {
    super('BAD_REQUEST', {
      error: 'invalid_client',
      error_description: 'Only the Dash bench daemon pairs with a code.',
    });
  }
}

/** Answers in the OAuth device flow's error shape: a bench asks for a code for itself, and a person claims it later, so a request that names a person is refused. */
export class BenchPairingUserBindingError extends APIError {
  override name = 'BenchPairingUserBindingError';

  constructor() {
    super('BAD_REQUEST', {
      error: 'invalid_request',
      error_description:
        'A bench asks for a code without naming a person. A person claims it at /pair.',
    });
  }
}

/** Answers in the OAuth device flow's error shape: a bench code never becomes a web session. */
export class BenchPairingSessionRedemptionError extends APIError {
  override name = 'BenchPairingSessionRedemptionError';

  constructor() {
    super('BAD_REQUEST', {
      error: 'invalid_request',
      error_description:
        'A bench code is redeemed for a key at /bench-pairing/key, never for a session.',
    });
  }
}

/** The code was approved without naming a bench, so it didn't come through Dash's approval. */
export class BenchPairingNotApprovedError extends APIError {
  override name = 'BenchPairingNotApprovedError';

  constructor() {
    super('BAD_REQUEST', {
      error: 'invalid_grant',
      error_description: 'That device code was not approved for a bench.',
    });
  }
}

/** Better Auth's own device endpoints would let a person approve a code without the fresh passkey sign-in, so Dash answers them as if they didn't exist. */
export class DeviceEndpointClosedError extends APIError {
  override name = 'DeviceEndpointClosedError';

  constructor() {
    super('NOT_FOUND', {
      code: 'NOT_FOUND',
      message: 'Pair a bench from /pair.',
    });
  }
}
