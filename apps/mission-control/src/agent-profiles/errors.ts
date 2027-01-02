import type {
  GithubAppPermissionNeed,
  GithubAppRejection,
} from '#src/agent-profiles/contracts/github-app-minting.ts';

/** The profile is unknown or in another workspace, or, for lending a token, the signed-in person didn't create it. Fastify answers with `statusCode` and `code`. */
export class AgentProfileNotFoundError extends Error {
  override name = 'AgentProfileNotFoundError';
  readonly statusCode = 404;
  readonly code = 'AGENT_PROFILE_NOT_FOUND';

  constructor(props: { agentProfileId: string }) {
    super(`No agent profile is called “${props.agentProfileId}”.`);
  }
}

/** The workspace already has an agent profile with this name, whatever its letter case. Fastify answers with `statusCode` and `code`. */
export class AgentProfileNameTakenError extends Error {
  override name = 'AgentProfileNameTakenError';
  readonly statusCode = 409;
  readonly code = 'AGENT_PROFILE_NAME_TAKEN';

  constructor(props: { profileName: string }) {
    super(`This workspace already has an agent called “${props.profileName}”.`);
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

/** GitHub's answers show the App is unfit, so nothing was stored. Fastify answers with `statusCode` and `code`. */
export class GithubAppRejectedError extends Error {
  override name = 'GithubAppRejectedError';
  readonly statusCode = 422;
  readonly code = 'GITHUB_APP_REJECTED';
  readonly reason: GithubAppRejection;
  readonly missing: readonly GithubAppPermissionNeed[];

  constructor(props: {
    reason: GithubAppRejection;
    missing: readonly GithubAppPermissionNeed[];
  }) {
    super(GithubAppRejectedError.explain(props.reason));
    this.reason = props.reason;
    this.missing = props.missing;
  }

  private static explain(reason: GithubAppRejection): string {
    switch (reason) {
      case 'key_mismatch':
        return 'The private key does not belong to this App and slug.';
      case 'installation_not_found':
        return 'The App has no installation with this id.';
      case 'suspended':
        return 'The installation is suspended.';
      case 'missing_permissions':
        return 'The installation lacks permissions agents need.';
    }
  }
}

/**
 * GitHub failed to answer while an App was being verified, its installation token minted or a
 * person's user token refreshed, or an agent App's grant could not be read. Fastify answers with
 * `statusCode` and `code`.
 */
export class GithubUnreachableError extends Error {
  override name = 'GithubUnreachableError';
  readonly statusCode = 502;
  readonly code = 'GITHUB_UNREACHABLE';

  constructor(props: { cause: unknown }) {
    super('GitHub could not be reached. Try again.', {
      cause: props.cause,
    });
  }
}

/** Agent identities are off because the secret that seals App keys is unset. Fastify answers with `statusCode` and `code`. */
export class AgentIdentityUnavailableError extends Error {
  override name = 'AgentIdentityUnavailableError';
  readonly statusCode = 503;
  readonly code = 'AGENT_IDENTITY_UNAVAILABLE';

  constructor() {
    super('Agent identities are turned off on this server.');
  }
}

/** The agent has no GitHub App whose key still opens, so someone who manages connections connects one. Fastify answers with `statusCode` and `code`. */
export class AgentGithubAppNotConnectedError extends Error {
  override name = 'AgentGithubAppNotConnectedError';
  readonly statusCode = 404;
  readonly code = 'AGENT_GITHUB_APP_NOT_CONNECTED';

  constructor(props: { agentProfileId: string }) {
    super(
      `Agent profile “${props.agentProfileId}” has no usable GitHub App connected.`,
    );
  }
}

/** GitHub refused to mint a token for the agent's App, or the App is broken. Fastify answers with `statusCode` and `code`. */
export class AgentGithubAppRefusedError extends Error {
  override name = 'AgentGithubAppRefusedError';
  readonly statusCode = 409;
  readonly code = 'AGENT_GITHUB_APP_REFUSED';

  constructor(props: { agentProfileId: string; reason: string }) {
    super(
      `The GitHub App of agent profile “${props.agentProfileId}” is broken. ${props.reason}`,
    );
  }
}

/**
 * A run asked for its agent's GitHub identity, which is broken or which GitHub refuses. Fastify
 * answers with `statusCode` and `code`.
 */
export class AgentIdentityBrokenError extends Error {
  override name = 'AgentIdentityBrokenError';
  readonly statusCode = 409;
  readonly code = 'AGENT_IDENTITY_BROKEN';

  constructor(props: { agentProfileId: string; cause?: unknown }) {
    super(
      `The GitHub identity of agent profile “${props.agentProfileId}” is broken.`,
      { cause: props.cause },
    );
  }
}

/**
 * The Claude token chosen for a run is gone, broken or no longer opens. Fastify answers with
 * `statusCode` and `code`.
 */
export class RunClaudeTokenUnavailableError extends Error {
  override name = 'RunClaudeTokenUnavailableError';
  readonly statusCode = 409;
  readonly code = 'CLAUDE_TOKEN_UNAVAILABLE';

  constructor() {
    super('The Claude token chosen for this run can no longer be used.');
  }
}

/**
 * A credential the run draws on was taken away: its task was marked, or its Claude token is no
 * longer lent to its agent by its starter. Fastify answers with `statusCode` and `code`.
 */
export class CredentialsRevokedError extends Error {
  override name = 'CredentialsRevokedError';
  readonly statusCode = 409;
  readonly code = 'CREDENTIALS_REVOKED';

  constructor() {
    super('A credential this run draws on was revoked.');
  }
}
