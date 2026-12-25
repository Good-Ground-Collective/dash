import { InMemoryLinkedAccountRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import { FakeGuestTokens } from '#src/github-feed/__tests__/support/guest-github-support.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { FakeInstallationPermissions } from '#src/github-feed/__tests__/support/pull-reviews/fake-installation-permissions.ts';
import { FakeOwnedGrants } from '#src/github-feed/__tests__/support/pull-reviews/fake-owned-grants.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import { ReadPullReviewState } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';

export const connectionId = '10000000-0000-4000-8000-000000000009';
export const reviewHeadSha = '7'.repeat(40);

/** A reader of pull request review state over fakes, and the targets it reads. */
export class PullReviewStateSetup {
  readonly permissions = new FakeInstallationPermissions();
  readonly grants = new FakeOwnedGrants();
  readonly guestTokens = new FakeGuestTokens();
  target: ReviewTarget | null = PullReviewStateSetup.owned();

  async reader(
    props: { permissions?: boolean } = {},
  ): Promise<ReadPullReviewState> {
    const linkedAccounts = new InMemoryLinkedAccountRepository();
    await linkedAccounts.save({
      userId: adaId,
      account: {
        provider: 'github',
        externalId: 'id-ada-example',
        url: 'https://github.com/ada-example',
        login: 'ada-example',
        kind: 'user',
      },
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: null,
      sealedRefreshToken: null,
      refreshTokenExpiresAt: null,
    });
    return new ReadPullReviewState({
      targets: { reviewTargetFor: async () => this.target },
      linkedAccounts,
      guestTokens: this.guestTokens,
      ownedGithub: () => this.grants,
      permissions: props.permissions === false ? null : this.permissions,
    });
  }

  addGuestToken(): void {
    this.guestTokens.tokens.set(connectionId, {
      organization: 'acme-labs',
      viewerLogin: 'ada-example',
      token: 'synthetic',
    });
  }

  static owned(overrides: Partial<ReviewTarget> = {}): ReviewTarget {
    return {
      connectionId,
      kind: 'owned',
      installationId: '42',
      repository: 'acme-labs/app',
      number: 7,
      title: 'Change 7',
      nodeId: 'PR_7',
      connectedBy: adaId,
      headSha: reviewHeadSha,
      author: 'grace-example',
      state: 'open',
      ...overrides,
    };
  }

  static guest(overrides: Partial<ReviewTarget> = {}): ReviewTarget {
    return PullReviewStateSetup.owned({
      kind: 'guest',
      installationId: null,
      ...overrides,
    });
  }
}
