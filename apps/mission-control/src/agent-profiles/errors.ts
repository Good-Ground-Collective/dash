/** The profile is unknown, or the signed-in person doesn't own it. Fastify answers with `statusCode` and `code`. */
export class AgentProfileNotFoundError extends Error {
  override name = 'AgentProfileNotFoundError';
  readonly statusCode = 404;
  readonly code = 'AGENT_PROFILE_NOT_FOUND';

  constructor(props: { agentProfileId: string }) {
    super(`No agent profile is called “${props.agentProfileId}”.`);
  }
}

/** The person already has an agent profile with this name, whatever its letter case. Fastify answers with `statusCode` and `code`. */
export class AgentProfileNameTakenError extends Error {
  override name = 'AgentProfileNameTakenError';
  readonly statusCode = 409;
  readonly code = 'AGENT_PROFILE_NAME_TAKEN';

  constructor(props: { profileName: string }) {
    super(`You already have an agent called “${props.profileName}”.`);
  }
}

/** Benches were assigned with no default among them. Fastify answers with `statusCode` and `code`. */
export class DefaultBenchRequiredError extends Error {
  override name = 'DefaultBenchRequiredError';
  readonly statusCode = 400;
  readonly code = 'DEFAULT_BENCH_REQUIRED';

  constructor() {
    super('Choose one of the listed benches as the default.');
  }
}

/** An agent profile route was called without a signed-in person. Fastify answers with `statusCode` and `code`. */
export class AgentProfilesSignInRequiredError extends Error {
  override name = 'AgentProfilesSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to manage agents.');
  }
}

/** The database accepted an agent profile write and returned no row to read back. */
export class AgentProfileStoreWriteError extends Error {
  override name = 'AgentProfileStoreWriteError';

  constructor() {
    super('Storing the agent profile returned no row.');
  }
}

/** The Claude token is unknown, or the person doesn't own it. Fastify answers with `statusCode` and `code`. */
export class ClaudeTokenNotFoundError extends Error {
  override name = 'ClaudeTokenNotFoundError';
  readonly statusCode = 404;
  readonly code = 'CLAUDE_TOKEN_NOT_FOUND';

  constructor(props: { claudeTokenId: string }) {
    super(`No Claude token is called “${props.claudeTokenId}”.`);
  }
}

/** No secret is set to seal Claude tokens with, so they can't be changed. Fastify answers with `statusCode` and `code`. */
export class ClaudeTokensUnavailableError extends Error {
  override name = 'ClaudeTokensUnavailableError';
  readonly statusCode = 503;
  readonly code = 'CLAUDE_TOKENS_UNAVAILABLE';

  constructor() {
    super('Claude tokens are not set up on this server.');
  }
}

/** The database accepted a Claude token write and returned no row to read back. */
export class ClaudeTokenStoreWriteError extends Error {
  override name = 'ClaudeTokenStoreWriteError';

  constructor() {
    super('Storing the Claude token returned no row.');
  }
}
