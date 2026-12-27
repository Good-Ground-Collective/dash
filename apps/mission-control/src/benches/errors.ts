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

/** Only the person who paired a bench marks it Personal or Shared. Fastify answers with `statusCode` and `code`. */
export class BenchPairerOnlyError extends Error {
  override name = 'BenchPairerOnlyError';
  readonly statusCode = 403;
  readonly code = 'BENCH_PAIRER_ONLY';

  constructor(props: { benchId: string }) {
    super(`Only the person who paired “${props.benchId}” can change that.`);
  }
}

/** A bench can't be marked Personal while another person's work on it is unfinished. Fastify answers with `statusCode` and `code`. */
export class BenchHasOthersWorkError extends Error {
  override name = 'BenchHasOthersWorkError';
  readonly statusCode = 409;
  readonly code = 'BENCH_HAS_OTHERS_WORK';

  constructor(props: { benchId: string }) {
    super(
      `Other people have unfinished work on “${props.benchId}”. It can be Personal once that work has finished or been cancelled.`,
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

/** The workspace has no bench with this id. Fastify answers with `statusCode` and `code`. */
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

/** A harness update that conflicted with an unfinished one could not be read back, because that one ended in between. Asking again settles it. */
export class BenchCommandRaceError extends Error {
  override name = 'BenchCommandRaceError';
  readonly statusCode = 409;
  readonly code = 'BENCH_COMMAND_RACE';

  constructor() {
    super('The update changed while it was being requested. Try again.');
  }
}

/** The bench was not paired with the harness update permission. Fastify answers with `statusCode` and `code`. */
export class BenchHarnessUpdateNotGrantedError extends Error {
  override name = 'BenchHarnessUpdateNotGrantedError';
  readonly statusCode = 403;
  readonly code = 'BENCH_HARNESS_UPDATE_NOT_GRANTED';

  constructor(props: { named: string }) {
    super(
      `Bench “${props.named}” was not paired with permission to update harnesses. Pair it again and approve updates.`,
    );
  }
}

/** Dash cannot update this harness on this bench: it publishes no release Dash tracks, or the bench has not reported it. Fastify answers with `statusCode` and `code`. */
export class BenchHarnessNotUpdatableError extends Error {
  override name = 'BenchHarnessNotUpdatableError';
  readonly statusCode = 422;
  readonly code = 'BENCH_HARNESS_NOT_UPDATABLE';

  constructor(props: { harnessId: string; named: string }) {
    super(`Dash cannot update “${props.harnessId}” on bench “${props.named}”.`);
  }
}

/** The bench reported on an update it has no unfinished request for, or named another harness than the request did. Fastify answers with `statusCode` and `code`. */
export class BenchCommandNotFoundError extends Error {
  override name = 'BenchCommandNotFoundError';
  readonly statusCode = 404;
  readonly code = 'BENCH_COMMAND_NOT_FOUND';

  constructor(props: { commandId: string; harnessId: string }) {
    super(
      `This bench has no unfinished update “${props.commandId}” for “${props.harnessId}”.`,
    );
  }
}
