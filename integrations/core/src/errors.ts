export class DuplicateIntegrationIdError extends Error {
  override name = 'DuplicateIntegrationIdError';

  constructor(props: { integrationId: string }) {
    super(
      `More than one integration is registered as '${props.integrationId}'`,
    );
  }
}

export class DuplicateCapabilityError extends Error {
  override name = 'DuplicateCapabilityError';

  constructor(props: { capabilityName: string }) {
    super(`Capability '${props.capabilityName}' is already provided`);
  }
}

/** The provider's app can't read trackers that this kind of account owns, such as GitHub Projects owned by a personal account. */
export class TrackerAccountUnsupportedError extends Error {
  override name = 'TrackerAccountUnsupportedError';

  constructor(props: { provider: string; accountKind: string }) {
    super(
      `${props.provider} doesn’t let its app read trackers owned by a ${props.accountKind} account`,
    );
  }
}

/** The provider's budget for the credential in use, the app’s installation or a person's Projects token, is used up, so no read with it can start before `resetAt`. */
export class TrackerRateLimitedError extends Error {
  override name = 'TrackerRateLimitedError';
  readonly provider: string;
  readonly resetAt: Date;

  constructor(props: { provider: string; resetAt: Date; cause?: unknown }) {
    super(
      `${props.provider} won’t answer until ${props.resetAt.toISOString()}`,
      { cause: props.cause },
    );
    this.provider = props.provider;
    this.resetAt = props.resetAt;
  }
}

/** The provider refused a person's own Projects token because it was revoked, expired or never valid. The stored token stays until they replace or remove it. */
export class ProjectsTokenRejectedError extends Error {
  override name = 'ProjectsTokenRejectedError';

  constructor(props: { provider: string; cause?: unknown }) {
    super(`${props.provider} refused the Projects token`, {
      cause: props.cause,
    });
  }
}

/** The provider has no such job in that repository, or it was removed. */
export class CheckJobNotFoundError extends Error {
  override name = 'CheckJobNotFoundError';

  constructor(props: { repository: string; jobId: number }) {
    super(`${props.repository} has no job ${String(props.jobId)}`);
  }
}

/** The provider refused to show a job or its log to the app, which lacks the permission to read pipeline runs. */
export class CheckJobLogsForbiddenError extends Error {
  override name = 'CheckJobLogsForbiddenError';

  constructor(props: { repository: string; cause?: unknown }) {
    super(`The app may not read job logs of ${props.repository}`, {
      cause: props.cause,
    });
  }
}

/** The provider is limiting how fast the app may call it, so the job or its log can be read again shortly. */
export class CheckJobLogsRateLimitedError extends Error {
  override name = 'CheckJobLogsRateLimitedError';

  constructor(props: { repository: string; cause?: unknown }) {
    super(`The provider is rate-limiting reads of ${props.repository}`, {
      cause: props.cause,
    });
  }
}

/** The provider has no such installation: the app was uninstalled, so nothing can be read through it any more. */
export class InstallationNotFoundError extends Error {
  override name = 'InstallationNotFoundError';

  constructor(props: {
    provider: string;
    installationId: string;
    cause?: unknown;
  }) {
    super(`${props.provider} has no installation ${props.installationId}`, {
      cause: props.cause,
    });
  }
}

/** The provider refused a person's token or refresh token because it was revoked, expired or already spent. They must authorize again. */
export class GrantRevokedError extends Error {
  override name = 'GrantRevokedError';

  constructor(props: { provider: string; cause?: unknown }) {
    super(`${props.provider} no longer accepts this person's grant`, {
      cause: props.cause,
    });
  }
}
