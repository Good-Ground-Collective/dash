export class ConfigError extends Error {
  override name = 'ConfigError';

  constructor(props: { details: string }) {
    super(`Invalid environment configuration:\n${props.details}`);
  }
}

export class WorkflowRuntimeError extends Error {
  override name = 'WorkflowRuntimeError';

  constructor(props: { message: string }) {
    super(props.message);
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class UnsupportedWriteMediaTypeError extends Error {
  override name = 'UnsupportedWriteMediaTypeError';
  readonly statusCode = 415;
  readonly code = 'JSON_REQUIRED';

  constructor() {
    super('Send this write as application/json.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class UntrustedOriginError extends Error {
  override name = 'UntrustedOriginError';
  readonly statusCode = 403;
  readonly code = 'ORIGIN_NOT_TRUSTED';

  constructor() {
    super('This write did not come from a Dash web origin.');
  }
}

/** Thrown while registering a write route that doesn't declare who calls it. */
export class UndeclaredWriteRouteError extends Error {
  override name = 'UndeclaredWriteRouteError';

  constructor(props: { method: string; url: string; problem: string }) {
    super(
      `${props.method} ${props.url} must declare config.writes as { kind: 'browser' } or { kind: 'machine', reason }: ${props.problem}`,
    );
  }
}

/** A schema whose largest JSON can't be bounded, such as one with an array and no `maxItems`. */
export class UnboundedJsonSchemaError extends Error {
  override name = 'UnboundedJsonSchemaError';

  constructor(props: { reason: string }) {
    super(`The schema has no largest JSON: ${props.reason}.`);
  }
}
