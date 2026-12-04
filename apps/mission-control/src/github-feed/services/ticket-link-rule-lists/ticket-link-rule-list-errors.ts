/** Fastify answers with `statusCode` and `code`. */
export class TicketLinkSignInRequiredError extends Error {
  override name = 'TicketLinkSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to choose your ticket links.');
  }
}

/** Fastify answers with `statusCode` and `code`. The connection does not exist or someone else made it, and the answer is the same either way. */
export class TicketLinkConnectionUnknownError extends Error {
  override name = 'TicketLinkConnectionUnknownError';
  readonly statusCode = 404;
  readonly code = 'CONNECTION_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`You have no GitHub connection ${props.connectionId}`);
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class TicketLinkPrefixTakenError extends Error {
  override name = 'TicketLinkPrefixTakenError';
  readonly statusCode = 409;
  readonly code = 'TICKET_LINK_PREFIX_TAKEN';

  constructor(props: { prefix: string }) {
    super(`This connection already has a ticket link for ${props.prefix}`);
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class TicketLinkRuleNotFoundError extends Error {
  override name = 'TicketLinkRuleNotFoundError';
  readonly statusCode = 404;
  readonly code = 'TICKET_LINK_RULE_NOT_FOUND';

  constructor(props: { ruleId: string }) {
    super(`This connection has no ticket link ${props.ruleId}`);
  }
}
