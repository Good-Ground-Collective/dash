import {
  type GuestPullRequestDetailsReader,
  guestPullRequestDetailsCapability,
  type IntegrationRegistry,
  pullRequestDetailsCapability,
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  type PullRequestDetails,
  type PullRequestDetailsReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { TicketLinks } from '#src/github-feed/contracts/pull-details/mentioned-ticket.ts';
import type { PullDetails } from '#src/github-feed/contracts/pull-details/pull-details.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestGuestTokenUnreadableError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import { PullDetailsCache } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import { PrefixTicketKeyMatcher } from '#src/github-feed/services/ticket-key-matcher/prefix-ticket-key-matcher.ts';
import type { TicketKeyMatcher } from '#src/github-feed/services/ticket-key-matcher/ticket-key-matcher.ts';

class PullRequestCredential {
  static of(target: PullRequestTarget): string {
    return target.kind === 'owned'
      ? `installation:${target.installationId}`
      : `connection:${target.connectionId}`;
  }
}

export interface PullDetailsReader {
  /** Rejects with `PullRequestUnknownError` for a pull request outside the person's connections or one GitHub no longer has, `PullRequestForbiddenError` when the connection may not read it, `PullRequestRateLimitedError` when GitHub is limiting it, `PullRequestUnavailableError` when GitHub can't be reached for a guest token, and the guest token errors when a guest connection's token can't be used. */
  read(props: { userId: string; id: string }): Promise<PullDetails>;
}

const cachedPullDetailsReaderPropsSchema = z.object({
  targets: z.custom<PullDetailsRepository>(),
  ticketLinkRules: z.custom<Pick<TicketLinkRuleRepository, 'listFor'>>(),
  owned: z
    .custom<PullRequestDetailsReader>()
    .nullable()
    .describe('Null when the GitHub App is not configured.'),
  guest: z
    .custom<GuestPullRequestDetailsReader>()
    .nullable()
    .describe('Null when GitHub offers no guest read.'),
  guestTokens: z
    .custom<Pick<GithubGuestVault, 'open'>>()
    .nullable()
    .describe('Null leaves guest connections unread.'),
  cache: z
    .custom<PullDetailsCache>()
    .default(() => new PullDetailsCache())
    .describe('Shared with whatever forgets a pull request after a review.'),
});

/**
 * A pull request's conversation, reviewers and closing issues, read from GitHub when someone
 * opens it. Only pull requests one of the person's own unsuspended connections reaches are
 * read, through an owned connection when one reaches it, and every request is checked that
 * way even when the details are already held. Closing issues depend on what the credential can
 * see, so details are held for one minute per installation or guest connection and node id.
 * The tickets the pull request mentions are found on every read from the connection's own
 * ticket link rules, so what is held never depends on them.
 */
export class CachedPullDetailsReader implements PullDetailsReader {
  private readonly targets: PullDetailsRepository;
  private readonly ticketLinkRules: Pick<TicketLinkRuleRepository, 'listFor'>;
  private readonly ticketKeyMatcher: TicketKeyMatcher =
    new PrefixTicketKeyMatcher();
  private readonly owned: PullRequestDetailsReader | null;
  private readonly guest: GuestPullRequestDetailsReader | null;
  private readonly guestTokens: Pick<GithubGuestVault, 'open'> | null;
  private readonly cache: PullDetailsCache;

  constructor(props: z.input<typeof cachedPullDetailsReaderPropsSchema>) {
    const valid = cachedPullDetailsReaderPropsSchema.parse(props);
    this.targets = valid.targets;
    this.ticketLinkRules = valid.ticketLinkRules;
    this.owned = valid.owned;
    this.guest = valid.guest;
    this.guestTokens = valid.guestTokens;
    this.cache = valid.cache;
  }

  async read(props: { userId: string; id: string }): Promise<PullDetails> {
    const target = await this.targets.pullRequestFor({
      connectedBy: props.userId,
      nodeId: props.id,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: props.id });
    }

    const connectionKind = target.kind;
    const credential = PullRequestCredential.of(target);
    const held = this.cache.get({ credential, id: props.id });
    if (held !== null) {
      return {
        ...held,
        id: props.id,
        connectionKind,
        ticketLinks: await this.ticketLinksFor(target, held),
      };
    }

    const startedAt = this.cache.startRead();
    try {
      const details = await this.readFromGithub(target, props.id);
      this.cache.set({ credential, id: props.id, details, startedAt });
      return {
        ...details,
        id: props.id,
        connectionKind,
        ticketLinks: await this.ticketLinksFor(target, details),
      };
    } catch (error) {
      if (error instanceof ProviderNotFoundError) {
        throw new PullRequestUnknownError({ id: props.id });
      }
      if (error instanceof ProviderForbiddenError) {
        throw new PullRequestForbiddenError({ cause: error });
      }
      if (
        error instanceof ProviderRateLimitedError ||
        error instanceof TrackerRateLimitedError
      ) {
        throw new PullRequestRateLimitedError({ cause: error });
      }
      if (error instanceof GuestTokenRejectedError) {
        throw new PullRequestGuestTokenRejectedError({ cause: error });
      }
      if (error instanceof GuestTokenUnavailableError) {
        throw new PullRequestUnavailableError({ cause: error });
      }
      throw error;
    }
  }

  private async ticketLinksFor(
    target: PullRequestTarget,
    details: PullRequestDetails,
  ): Promise<TicketLinks> {
    const rules = await this.ticketLinkRules.listFor({
      connectionId: target.connectionId,
    });
    return {
      links: this.ticketKeyMatcher.match({
        title: target.title,
        description: details.description.body,
        rules,
      }),
      hasRules: rules.length > 0,
    };
  }

  private async readFromGithub(
    target: PullRequestTarget,
    id: string,
  ): Promise<PullRequestDetails> {
    const { repository, number } = target;
    if (target.kind === 'owned') {
      if (this.owned === null || target.installationId === null) {
        throw new PullRequestUnknownError({ id });
      }
      return this.owned.read({
        installationId: target.installationId,
        repository,
        number,
      });
    }

    if (this.guest === null || this.guestTokens === null) {
      throw new PullRequestUnknownError({ id });
    }
    const opened = await this.guestTokens.open({
      connectionId: target.connectionId,
    });
    if (opened === null) {
      throw new PullRequestGuestTokenUnreadableError();
    }
    return this.guest.read({
      connectionId: target.connectionId,
      token: opened.token,
      repository,
      number,
    });
  }

  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: PullDetailsRepository;
    ticketLinkRules: Pick<TicketLinkRuleRepository, 'listFor'>;
    guestTokens: Pick<GithubGuestVault, 'open'> | null;
    cache?: PullDetailsCache;
  }): CachedPullDetailsReader {
    const github = ({ integration }: { integration: { provider: string } }) =>
      integration.provider === 'github';
    return new CachedPullDetailsReader({
      targets: props.targets,
      ticketLinkRules: props.ticketLinkRules,
      owned:
        props.registry.offering(pullRequestDetailsCapability).find(github)
          ?.implementation ?? null,
      guest:
        props.registry.offering(guestPullRequestDetailsCapability).find(github)
          ?.implementation ?? null,
      guestTokens: props.guestTokens,
      cache: props.cache,
    });
  }
}
