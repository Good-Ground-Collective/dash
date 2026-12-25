import {
  type IntegrationRegistry,
  type InstallationPermissions,
  type InstallationPermissionsReader,
  type UserGrant,
  installationPermissionsCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type {
  PullReviewState,
  ReviewAction,
  ReviewBlockCode,
} from '#src/github-feed/contracts/pull-reviews/pull-review-state.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import type { ReviewTargetRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';

export const installationPermissionsLifetimeMs = 5 * 60 * 1000;

export interface PullReviewStateReader {
  /** Rejects with `PullRequestUnknownError` for a pull request outside the workspace's connections. */
  read(props: {
    workspaceId: string;
    userId: string;
    id: string;
  }): Promise<PullReviewState>;
}

export interface InstallationPermissionsCache {
  /** Drops what is held for the installation, so the next read asks GitHub again. */
  forgetPermissions(props: { installationId: string }): void;
}

interface Posting {
  postsAs: string | null;
  guestAccess:
    'not-yours' | 'unreadable' | 'unknown' | 'granted' | 'missing' | null;
}

interface CachedPermissions {
  value: InstallationPermissions;
  expiresAt: number;
}

const readPullReviewStatePropsSchema = z.object({
  targets: z.custom<ReviewTargetRepository>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
  guestTokens: z
    .custom<Pick<GithubGuestVault, 'open' | 'reviewAccess'>>()
    .nullable()
    .describe('Null leaves guest connections unreadable.'),
  ownedGithub:
    z.custom<() => Pick<OwnedConnections, 'userGrant'> | undefined>(),
  permissions: z
    .custom<InstallationPermissionsReader>()
    .nullable()
    .describe(
      'Null when GitHub offers no installation permissions, which leaves the actions allowed.',
    ),
});

/**
 * Whether the person can review a pull request from Dash and the login the review would post
 * as. Only open pull requests can be reviewed. An owned connection posts with the person's
 * App user token, so it needs a grant and an installation that may write pull requests; a
 * guest connection posts as whoever added its token, so only that person may use it, and it
 * needs a token that is not known to lack the permission. What is not known,
 * as when the installation's permissions can't be read, leaves the actions allowed, because
 * the post itself has the final word. Installation permissions are held for five minutes, or
 * until they are forgotten.
 */
export class ReadPullReviewState
  implements PullReviewStateReader, InstallationPermissionsCache
{
  private readonly targets: ReviewTargetRepository;
  private readonly linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
  private readonly guestTokens: Pick<
    GithubGuestVault,
    'open' | 'reviewAccess'
  > | null;
  private readonly ownedGithub: () =>
    Pick<OwnedConnections, 'userGrant'> | undefined;
  private readonly permissions: InstallationPermissionsReader | null;
  private readonly held = new Map<string, CachedPermissions>();
  private readonly timesForgotten = new Map<string, number>();

  constructor(props: z.input<typeof readPullReviewStatePropsSchema>) {
    const valid = readPullReviewStatePropsSchema.parse(props);
    this.targets = valid.targets;
    this.linkedAccounts = valid.linkedAccounts;
    this.guestTokens = valid.guestTokens;
    this.ownedGithub = valid.ownedGithub;
    this.permissions = valid.permissions;
  }

  async read(props: {
    workspaceId: string;
    userId: string;
    id: string;
  }): Promise<PullReviewState> {
    const target = await this.targets.reviewTargetFor({
      workspaceId: props.workspaceId,
      userId: props.userId,
      nodeId: props.id,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: props.id });
    }

    const posting = await this.postingFor(target, props.userId);
    const blocked = await this.blockOf(target, props.userId, posting);
    const ownPullRequest =
      posting.postsAs !== null &&
      target.author?.toLowerCase() === posting.postsAs.toLowerCase();
    const own = ownPullRequest
      ? ReadPullReviewState.action(target, 'own-pull-request')
      : ReadPullReviewState.allowed();
    const general =
      blocked === null
        ? ReadPullReviewState.allowed()
        : ReadPullReviewState.action(target, blocked);

    return {
      pullRequestId: props.id,
      connectionKind: target.kind,
      postsAs: posting.postsAs,
      headSha: target.headSha,
      actions: {
        approve: blocked === null ? own : general,
        requestChanges: blocked === null ? own : general,
        comment: general,
      },
    };
  }

  forgetPermissions(props: { installationId: string }): void {
    const { installationId } = props;
    this.timesForgotten.set(
      installationId,
      (this.timesForgotten.get(installationId) ?? 0) + 1,
    );
    this.held.delete(installationId);
  }

  private async postingFor(
    target: ReviewTarget,
    userId: string,
  ): Promise<Posting> {
    if (target.kind === 'owned') {
      const linked = await this.linkedAccounts.find({
        userId,
        provider: 'github',
      });
      return { postsAs: linked?.account.login ?? null, guestAccess: null };
    }

    if (target.connectedBy !== userId) {
      return { postsAs: null, guestAccess: 'not-yours' };
    }

    const props = { connectionId: target.connectionId };
    const opened = await this.guestTokens?.open(props);
    if (opened === null || opened === undefined) {
      return { postsAs: null, guestAccess: 'unreadable' };
    }
    const access = await this.guestTokens?.reviewAccess(props);
    if (access === null || access === undefined) {
      return { postsAs: null, guestAccess: 'unreadable' };
    }
    return { postsAs: opened.viewerLogin, guestAccess: access.reviewAccess };
  }

  private async blockOf(
    target: ReviewTarget,
    userId: string,
    posting: Posting,
  ): Promise<ReviewBlockCode | null> {
    if (target.state !== 'open') {
      return 'not-open';
    }
    if (posting.guestAccess === 'not-yours') {
      return 'guest-token-not-yours';
    }
    if (posting.guestAccess === 'unreadable') {
      return 'guest-token-unreadable';
    }
    if (posting.guestAccess === 'missing') {
      return 'guest-token-missing-permission';
    }
    if (target.kind === 'guest') {
      return null;
    }

    if ((await this.grantOf(userId)) === null) {
      return 'authorize-again';
    }
    const permission = await this.installationPullRequests(
      target.installationId,
    );
    return permission === 'none' || permission === 'read'
      ? 'installation-missing-permission'
      : null;
  }

  /** Null when the person has no grant; undefined when that can't be told, which leaves the grant unknown. */
  private async grantOf(userId: string): Promise<UserGrant | null | undefined> {
    try {
      return await this.ownedGithub()?.userGrant({ userId });
    } catch {
      return undefined;
    }
  }

  private async installationPullRequests(
    installationId: string | null,
  ): Promise<InstallationPermissions['pullRequests'] | null> {
    if (installationId === null || this.permissions === null) {
      return null;
    }
    const cached = this.held.get(installationId);
    if (cached !== undefined && cached.expiresAt > Date.now()) {
      return cached.value.pullRequests;
    }

    const forgottenBefore = this.timesForgotten.get(installationId);
    try {
      const value = await this.permissions.read({ installationId });
      if (this.timesForgotten.get(installationId) === forgottenBefore) {
        this.held.set(installationId, {
          value,
          expiresAt: Date.now() + installationPermissionsLifetimeMs,
        });
      }
      return value.pullRequests;
    } catch {
      return null;
    }
  }

  private static readonly MESSAGES = {
    'not-open': () => 'Only open pull requests can be reviewed from Dash.',
    'authorize-again': () =>
      'Dash can no longer post as you. Connect GitHub again in Settings.',
    'installation-missing-permission': (owner) =>
      PullReviewPermissionWording.installation(owner),
    'guest-token-missing-permission': (owner) =>
      PullReviewPermissionWording.guestToken(owner),
    'guest-token-unreadable': (owner) =>
      `Dash can no longer read the token you gave for ${owner}. Add it again in Settings.`,
    'guest-token-not-yours': (owner) =>
      PullReviewPermissionWording.guestTokenNotYours(owner),
    'own-pull-request': () =>
      "You can't approve or request changes on your own pull request. You can still comment.",
  } satisfies Record<ReviewBlockCode, (owner: string) => string>;

  /** Reads through whatever the registry offers for GitHub. */
  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: ReviewTargetRepository;
    linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
    guestTokens: Pick<GithubGuestVault, 'open' | 'reviewAccess'> | null;
    ownedGithub: () => Pick<OwnedConnections, 'userGrant'> | undefined;
  }): ReadPullReviewState {
    return new ReadPullReviewState({
      targets: props.targets,
      linkedAccounts: props.linkedAccounts,
      guestTokens: props.guestTokens,
      ownedGithub: props.ownedGithub,
      permissions:
        props.registry
          .offering(installationPermissionsCapability)
          .find(({ integration }) => integration.provider === 'github')
          ?.implementation ?? null,
    });
  }

  private static allowed(): ReviewAction {
    return { allowed: true, reason: null };
  }

  private static action(
    target: ReviewTarget,
    code: ReviewBlockCode,
  ): ReviewAction {
    const owner = target.repository.split('/')[0] ?? target.repository;
    return {
      allowed: false,
      reason: { code, message: ReadPullReviewState.MESSAGES[code](owner) },
    };
  }
}
