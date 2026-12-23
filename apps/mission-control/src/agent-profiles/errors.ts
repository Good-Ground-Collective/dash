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
