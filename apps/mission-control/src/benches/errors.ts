/** Fastify answers with `statusCode` and `code`. */
export class BenchMismatchError extends Error {
  override name = 'BenchMismatchError';
  readonly statusCode = 403;
  readonly code = 'BENCH_MISMATCH';

  constructor(props: { named: string }) {
    super(
      `This key doesn't belong to bench “${props.named}” and can't report for it.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class BenchConfigForbiddenError extends Error {
  override name = 'BenchConfigForbiddenError';
  readonly statusCode = 403;
  readonly code = 'BENCH_CONFIG_FORBIDDEN';

  constructor(props: { named: string }) {
    super(`This key can't read the config of bench “${props.named}”.`);
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class BenchesSignInRequiredError extends Error {
  override name = 'BenchesSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to see benches.');
  }
}

/** The bench is unknown, or the signed-in person doesn't own it. Fastify answers with `statusCode` and `code`. */
export class BenchNotFoundError extends Error {
  override name = 'BenchNotFoundError';
  readonly statusCode = 404;
  readonly code = 'BENCH_NOT_FOUND';

  constructor(props: { benchId: string }) {
    super(`No bench is called “${props.benchId}”.`);
  }
}

export class BenchReportRetentionNotRegisteredError extends Error {
  override name = 'BenchReportRetentionNotRegisteredError';

  constructor() {
    super('Register the bench report retention workflow before activating it');
  }
}

/** A bench state was asked of a service account that has no bench id, so it is not a bench account. */
export class NotABenchAccountError extends Error {
  override name = 'NotABenchAccountError';

  constructor() {
    super('This service account is not a bench account');
  }
}
