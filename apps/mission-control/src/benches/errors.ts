/** Fastify answers with `statusCode` and `code`. */
export class BenchConfigForbiddenError extends Error {
  override name = 'BenchConfigForbiddenError';
  readonly statusCode = 403;
  readonly code = 'BENCH_CONFIG_FORBIDDEN';

  constructor(props: { named: string }) {
    super(`This key can't read the config of bench “${props.named}”.`);
  }
}

/** The bench is unknown, or the signed-in person doesn't own it. */
export class BenchNotFoundError extends Error {
  override name = 'BenchNotFoundError';
  readonly statusCode = 404;
  readonly code = 'BENCH_NOT_FOUND';

  constructor(props: { benchId: string }) {
    super(`You have no bench “${props.benchId}”.`);
  }
}

export class BenchSettingsSignInRequiredError extends Error {
  override name = 'BenchSettingsSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to see bench settings.');
  }
}
