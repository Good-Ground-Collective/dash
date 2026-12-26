import { APIError } from 'better-auth/api';
import { z } from 'zod';

const deviceFlowErrorBodySchema = z
  .object({ error: z.string(), errorDescription: z.string() })
  .transform((body) => ({
    error: body.error,
    error_description: body.errorDescription,
  }));

/** An answer in the OAuth device flow's error shape, which the bench's daemon reads. */
class DeviceFlowError extends APIError {
  override name = 'DeviceFlowError';

  constructor(props: {
    status: 'BAD_REQUEST';
    error: string;
    errorDescription: string;
  }) {
    super(
      props.status,
      deviceFlowErrorBodySchema.parse({
        error: props.error,
        errorDescription: props.errorDescription,
      }),
    );
  }
}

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
export class BenchPairingClientRejectedError extends DeviceFlowError {
  override name = 'BenchPairingClientRejectedError';

  constructor() {
    super({
      status: 'BAD_REQUEST',
      error: 'invalid_client',
      errorDescription: 'Only the Dash bench daemon pairs with a code.',
    });
  }
}

/** Answers in the OAuth device flow's error shape: a bench asks for a code for itself, and a person claims it later, so a request that names a person is refused. */
export class BenchPairingUserBindingError extends DeviceFlowError {
  override name = 'BenchPairingUserBindingError';

  constructor() {
    super({
      status: 'BAD_REQUEST',
      error: 'invalid_request',
      errorDescription:
        'A bench asks for a code without naming a person. A person claims it at /pair.',
    });
  }
}

/** Answers in the OAuth device flow's error shape: a bench code never becomes a web session. */
export class BenchPairingSessionRedemptionError extends DeviceFlowError {
  override name = 'BenchPairingSessionRedemptionError';

  constructor() {
    super({
      status: 'BAD_REQUEST',
      error: 'invalid_request',
      errorDescription:
        'A bench code is redeemed for a key at /bench-pairing/key, never for a session.',
    });
  }
}

/** The code was approved without naming a bench, so it didn't come through Dash's approval. */
export class BenchPairingNotApprovedError extends DeviceFlowError {
  override name = 'BenchPairingNotApprovedError';

  constructor() {
    super({
      status: 'BAD_REQUEST',
      error: 'invalid_grant',
      errorDescription: 'That device code was not approved for a bench.',
    });
  }
}

/** Another person's bench account took the bench id in the approved workspace after approval, so the code can't pair it. */
export class BenchPairingIdTakenError extends DeviceFlowError {
  override name = 'BenchPairingIdTakenError';

  constructor() {
    super({
      status: 'BAD_REQUEST',
      error: 'access_denied',
      errorDescription:
        'Another person already has a bench with that name. Run pair again and approve it under a different name.',
    });
  }
}

/** The person who approved the code is not in the workspace they approved it for. Leaving deletes their approved codes, so this answers a code whose approval was stored after they left. */
export class BenchPairingApproverLeftError extends DeviceFlowError {
  override name = 'BenchPairingApproverLeftError';

  constructor() {
    super({
      status: 'BAD_REQUEST',
      error: 'access_denied',
      errorDescription:
        'The person who approved this bench is no longer in the workspace. Run pair again.',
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
