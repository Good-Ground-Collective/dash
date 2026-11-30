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
export class BenchesSignInRequiredError extends Error {
  override name = 'BenchesSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to see benches.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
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

/** A bench's state was read for an account that has no bench id, straight after the report that wrote it. */
export class BenchStateNotRecordedError extends Error {
  override name = 'BenchStateNotRecordedError';

  constructor() {
    super('No bench state is held for the account that just reported');
  }
}
