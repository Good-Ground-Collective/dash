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

/**
 * The person's credentials can see nothing of the provider by that name, such as a Jira space key
 * the site doesn't have.
 */
export class TrackerScopeNotFoundError extends Error {
  override name = 'TrackerScopeNotFoundError';
  readonly scope: string;

  constructor(props: { provider: string; scope: string; cause?: unknown }) {
    super(`${props.provider} shows nothing named ${props.scope}`, {
      cause: props.cause,
    });
    this.scope = props.scope;
  }
}

/**
 * The provider refused the person's stored credentials, or what they may read with them, so asking
 * again can't work until they are replaced.
 */
export class TrackerAccessRefusedError extends Error {
  override name = 'TrackerAccessRefusedError';

  constructor(props: { provider: string; cause?: unknown }) {
    super(`${props.provider} refused the stored credentials`, {
      cause: props.cause,
    });
  }
}

/**
 * A followed Project was deleted, or the credential in use can no longer read it.
 */
export class TrackerProjectUnreadableError extends Error {
  override name = 'TrackerProjectUnreadableError';

  constructor(props: { provider: string; projectId: string }) {
    super(`${props.provider} shows no Project ${props.projectId} to read`);
  }
}

/** No site of the provider answers at that address: it doesn't exist, whatever answers isn't the provider, or the address is not one of the provider's. */
export class SiteNotFoundError extends Error {
  override name = 'SiteNotFoundError';

  constructor(props: { provider: string; site: string; cause?: unknown }) {
    super(`${props.provider} has no site at ${props.site}`, {
      cause: props.cause,
    });
  }
}

/** The login can't be used: the site refused it as wrong, revoked or expired, or it is not one that can be sent. */
export class SiteCredentialsRejectedError extends Error {
  override name = 'SiteCredentialsRejectedError';

  constructor(props: { provider: string; site: string; cause?: unknown }) {
    super(`${props.provider} refused the credentials for ${props.site}`, {
      cause: props.cause,
    });
  }
}

/** The credentials are valid, but the account may not use the provider's product on that site. */
export class SiteAccessDeniedError extends Error {
  override name = 'SiteAccessDeniedError';

  constructor(props: { provider: string; site: string; cause?: unknown }) {
    super(`The account has no ${props.provider} access on ${props.site}`, {
      cause: props.cause,
    });
  }
}

/**
 * The credentials are valid, but the account may not administer the provider's product on that
 * site.
 */
export class JiraAdminRequiredError extends Error {
  override name = 'JiraAdminRequiredError';

  constructor(props: { provider: string; site: string }) {
    super(
      `The account is not a ${props.provider} administrator on ${props.site}`,
    );
  }
}

/** The site gave no usable answer, such as a timeout or a server error, so the credentials are neither accepted nor refused. */
export class SiteUnavailableError extends Error {
  override name = 'SiteUnavailableError';

  constructor(props: { provider: string; site: string; cause?: unknown }) {
    super(`${props.provider} did not answer for ${props.site}`, {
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

/** The provider has no such pull request in that repository, or the credential in use can't see the repository. */
export class PullRequestNotFoundError extends Error {
  override name = 'PullRequestNotFoundError';

  constructor(props: { repository: string; number: number }) {
    super(`${props.repository} has no pull request ${String(props.number)}`);
  }
}

/** The pull request's head changed while its files were being read, so what was read may mix two heads and asking again can work. */
export class PullRequestHeadMovedError extends Error {
  override name = 'PullRequestHeadMovedError';

  constructor(props: { repository: string; number: number }) {
    super(
      `The head of ${props.repository} pull request ${String(props.number)} changed while its files were read`,
    );
  }
}

/** The provider refused to show a pull request to the credential in use, which lacks the permission to read pull requests. */
export class PullRequestForbiddenError extends Error {
  override name = 'PullRequestForbiddenError';

  constructor(props: { repository: string; cause?: unknown }) {
    super(`The credential may not read pull requests of ${props.repository}`, {
      cause: props.cause,
    });
  }
}

/** The provider is limiting how fast the credential in use may call it, so the call can be made again after `resetAt`. */
export class PullRequestRateLimitedError extends Error {
  override name = 'PullRequestRateLimitedError';
  readonly resetAt: Date;

  constructor(props: { repository: string; resetAt: Date; cause?: unknown }) {
    super(
      `The provider is rate-limiting calls about pull requests of ${props.repository} until ${props.resetAt.toISOString()}`,
      { cause: props.cause },
    );
    this.resetAt = props.resetAt;
  }
}

/** The provider refused to take a review from the person's token. `missingPermission` is true when the token lacks the permission to review pull requests, false when GitHub gave no such reason. */
export class PullRequestReviewForbiddenError extends Error {
  override name = 'PullRequestReviewForbiddenError';
  readonly repository: string;
  readonly missingPermission: boolean;

  constructor(props: {
    repository: string;
    missingPermission: boolean;
    cause?: unknown;
  }) {
    super(`The token may not review pull requests of ${props.repository}`, {
      cause: props.cause,
    });
    this.repository = props.repository;
    this.missingPermission = props.missingPermission;
  }
}

/** The provider understood the review and won't take it: `own-pull-request` when the person can't approve or request changes on their own pull request, `other` for any other refusal, with the provider's `message`. */
export class PullRequestReviewRefusedError extends Error {
  override name = 'PullRequestReviewRefusedError';
  readonly repository: string;
  readonly reason: 'own-pull-request' | 'other';

  constructor(props: {
    repository: string;
    reason: 'own-pull-request' | 'other';
    message: string;
    cause?: unknown;
  }) {
    super(props.message, { cause: props.cause });
    this.repository = props.repository;
    this.reason = props.reason;
  }
}

/** The provider accepted the review, so it is posted, but its answer could not be read. It must not be retried, because a second post would be a second review. */
export class PullRequestReviewUnreadableError extends Error {
  override name = 'PullRequestReviewUnreadableError';
  readonly repository: string;

  constructor(props: { repository: string; cause?: unknown }) {
    super(
      `The review on ${props.repository} was posted, but the provider's answer could not be read`,
      { cause: props.cause },
    );
    this.repository = props.repository;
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

/** The provider refused a person's sign-in code, token or refresh token, as when it was revoked, expired or already spent. They must authorize again. */
export class GrantRevokedError extends Error {
  override name = 'GrantRevokedError';

  constructor(props: { provider: string; cause?: unknown }) {
    super(`${props.provider} no longer accepts this person's grant`, {
      cause: props.cause,
    });
  }
}

/** The provider refused a person's own guest token because it was revoked, expired or never valid. The stored token stays until they replace or remove it. */
export class GuestTokenRejectedError extends Error {
  override name = 'GuestTokenRejectedError';

  constructor(props: { provider: string; cause?: unknown }) {
    super(`${props.provider} refused the guest token`, { cause: props.cause });
  }
}

/** No organization of the provider with that name is visible to the token: it doesn't exist, or the token can't reach it. */
export class GuestOrganizationNotFoundError extends Error {
  override name = 'GuestOrganizationNotFoundError';

  constructor(props: {
    provider: string;
    organization: string;
    cause?: unknown;
  }) {
    super(
      `${props.provider} has no organization ${props.organization} to this token`,
      {
        cause: props.cause,
      },
    );
  }
}

/** A classic guest token lacks scopes Dash needs. `missing` names each one so the person can make a token that has them. */
export class GuestTokenScopesMissingError extends Error {
  override name = 'GuestTokenScopesMissingError';
  readonly missing: readonly string[];

  constructor(props: { provider: string; missing: readonly string[] }) {
    super(
      `${props.provider} guest token lacks the ${props.missing.join(', ')} scope`,
    );
    this.missing = props.missing;
  }
}

/** The organization refused the token with a 403 that is not a single sign-on or rate-limit refusal, as when it restricts classic tokens or limits access to allowed IP addresses. `reason` is GitHub's message. */
export class GuestTokenForbiddenByOrganizationError extends Error {
  override name = 'GuestTokenForbiddenByOrganizationError';
  readonly organization: string;
  readonly reason: string;

  constructor(props: {
    provider: string;
    organization: string;
    reason: string;
    cause?: unknown;
  }) {
    super(
      `${props.provider} organization ${props.organization} forbids the guest token: ${props.reason}`,
      { cause: props.cause },
    );
    this.organization = props.organization;
    this.reason = props.reason;
  }
}

/** The organization enforces single sign-on and the token isn't authorized for it. `authorizeUrl` is where the provider says to authorize it. */
export class GuestTokenSsoRequiredError extends Error {
  override name = 'GuestTokenSsoRequiredError';
  readonly organization: string;
  readonly authorizeUrl: string | null;

  constructor(props: {
    provider: string;
    organization: string;
    authorizeUrl: string | null;
    cause?: unknown;
  }) {
    super(
      `${props.provider} requires the guest token to be authorized for ${props.organization} single sign-on`,
      { cause: props.cause },
    );
    this.organization = props.organization;
    this.authorizeUrl = props.authorizeUrl;
  }
}

/** The provider gave no usable answer to a guest token check, so the token is neither accepted nor refused. */
export class GuestTokenUnavailableError extends Error {
  override name = 'GuestTokenUnavailableError';

  constructor(props: { provider: string; cause?: unknown }) {
    super(`${props.provider} gave no usable answer about the guest token`, {
      cause: props.cause,
    });
  }
}
