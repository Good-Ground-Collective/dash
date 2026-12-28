import {
  type GuestPullRequestDetailsReader,
  guestPullRequestDetailsCapability,
  type IntegrationRegistry,
  pullRequestDetailsCapability,
  type PullRequestDetails,
  type PullRequestDetailsReader,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { TicketLinks } from '#src/github-feed/contracts/pull-details/mentioned-ticket.ts';
import type { PullDetails } from '#src/github-feed/contracts/pull-details/pull-details.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import { PullDetailsCache } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import { PullGithubReads } from '#src/github-feed/services/pull-github-reads/pull-github-reads.ts';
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
  /** Rejects with `PullRequestUnknownError` for a pull request outside the workspace's connections or one GitHub no longer has, `PullRequestForbiddenError` when the connection may not read it, `PullRequestRateLimitedError` when GitHub is limiting it, `PullRequestUnavailableError` when GitHub can't be reached for a guest token, and the guest token errors when a guest connection's token can't be used. */
  read(props: {
    workspaceId: string;
    userId: string;
    id: string;
  }): Promise<PullDetails>;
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
 * opens it. Only pull requests one of the workspace's unsuspended connections reaches are
 * read, through the reader's own connection when one reaches it and otherwise an owned one
 * first, and every request is checked that way even when the details are already held. Closing issues depend on what the credential can
 * see, so details are held for one minute per installation or guest connection and node id.
 * The tickets the pull request mentions are found on every read from the connection's own
 * ticket link rules, so what is held never depends on them.
 */
export class CachedPullDetailsReader implements PullDetailsReader {
  private readonly targets: PullDetailsRepository;
  private readonly ticketLinkRules: Pick<TicketLinkRuleRepository, 'listFor'>;
  private readonly ticketKeyMatcher: TicketKeyMatcher =
    new PrefixTicketKeyMatcher();
  private readonly reads: PullGithubReads<
    PullRequestDetailsReader,
    GuestPullRequestDetailsReader
  >;
  private readonly cache: PullDetailsCache;

  constructor(props: z.input<typeof cachedPullDetailsReaderPropsSchema>) {
    const valid = cachedPullDetailsReaderPropsSchema.parse(props);
    this.targets = valid.targets;
    this.ticketLinkRules = valid.ticketLinkRules;
    this.reads = new PullGithubReads({
      owned: valid.owned,
      guest: valid.guest,
      guestTokens: valid.guestTokens,
    });
    this.cache = valid.cache;
  }

  async read(props: {
    workspaceId: string;
    userId: string;
    id: string;
  }): Promise<PullDetails> {
    const target = await this.targets.pullRequestFor({
      workspaceId: props.workspaceId,
      userId: props.userId,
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
        ticketLinks: await this.ticketLinksFor(props.workspaceId, target, held),
      };
    }

    const startedAt = this.cache.startRead();
    const details = await this.reads.read({
      target,
      id: props.id,
      owned: (reader, installationId) =>
        reader.read({
          installationId,
          repository: target.repository,
          number: target.number,
        }),
      guest: (reader, guest) =>
        reader.read({
          ...guest,
          repository: target.repository,
          number: target.number,
        }),
    });
    this.cache.set({ credential, id: props.id, details, startedAt });
    return {
      ...details,
      id: props.id,
      connectionKind,
      ticketLinks: await this.ticketLinksFor(
        props.workspaceId,
        target,
        details,
      ),
    };
  }

  private async ticketLinksFor(
    workspaceId: string,
    target: PullRequestTarget,
    details: PullRequestDetails,
  ): Promise<TicketLinks> {
    const rules = await this.ticketLinkRules.listFor({
      workspaceId,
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

  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: PullDetailsRepository;
    ticketLinkRules: Pick<TicketLinkRuleRepository, 'listFor'>;
    guestTokens: Pick<GithubGuestVault, 'open'> | null;
    cache?: PullDetailsCache;
  }): CachedPullDetailsReader {
    return new CachedPullDetailsReader({
      targets: props.targets,
      ticketLinkRules: props.ticketLinkRules,
      owned: PullGithubReads.github({
        registry: props.registry,
        capability: pullRequestDetailsCapability,
      }),
      guest: PullGithubReads.github({
        registry: props.registry,
        capability: guestPullRequestDetailsCapability,
      }),
      guestTokens: props.guestTokens,
      cache: props.cache,
    });
  }
}
