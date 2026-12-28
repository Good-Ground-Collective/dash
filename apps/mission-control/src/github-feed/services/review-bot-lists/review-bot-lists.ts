import { z } from 'zod';

import type { ReviewBotListResult } from '#src/github-feed/contracts/review-bot-login.ts';
import { ReviewBotConnectionUnknownError } from '#src/github-feed/errors.ts';
import type { GithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/github-connection-workspaces.ts';
import type { ReviewBotRepository } from '#src/github-feed/repositories/review-bots/review-bot-repository.ts';

const seededReviewBotListsPropsSchema = z.object({
  bots: z.custom<ReviewBotRepository>(),
  connections: z.custom<GithubConnectionWorkspaces>(),
  seedLogin: z
    .string()
    .min(1)
    .describe(
      'The normalised login a connection with no list of its own reviews by.',
    ),
});

/** Which logins count as review bots on each GitHub connection. */
export interface ReviewBotLists {
  /** The logins of each of `connectionIds`: its saved list, or the seed default when it has none. */
  forConnections(props: {
    workspaceId: string;
    connectionIds: readonly string[];
  }): Promise<Map<string, string[]>>;
  /** The list of one of the workspace's connections. Any other connection is unknown. */
  read(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<ReviewBotListResult>;
  /** Replaces the whole list of one of the workspace's connections. Any other connection is unknown. */
  replace(props: {
    workspaceId: string;
    connectionId: string;
    logins: string[];
  }): Promise<ReviewBotListResult>;
}

export class SeededReviewBotLists implements ReviewBotLists {
  private readonly bots: ReviewBotRepository;
  private readonly connections: GithubConnectionWorkspaces;
  private readonly seedLogin: string;

  constructor(props: z.input<typeof seededReviewBotListsPropsSchema>) {
    const parsed = seededReviewBotListsPropsSchema.parse(props);
    this.bots = parsed.bots;
    this.connections = parsed.connections;
    this.seedLogin = parsed.seedLogin;
  }

  async forConnections(props: {
    workspaceId: string;
    connectionIds: readonly string[];
  }): Promise<Map<string, string[]>> {
    const saved = await this.bots.listsFor(props);

    return new Map(
      props.connectionIds.map((id) => [id, saved.get(id) ?? [this.seedLogin]]),
    );
  }

  async read(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<ReviewBotListResult> {
    await this.requireInWorkspace(props);
    const saved = (
      await this.bots.listsFor({
        workspaceId: props.workspaceId,
        connectionIds: [props.connectionId],
      })
    ).get(props.connectionId);

    return saved === undefined
      ? { logins: [this.seedLogin], saved: false }
      : { logins: saved, saved: true };
  }

  async replace(props: {
    workspaceId: string;
    connectionId: string;
    logins: string[];
  }): Promise<ReviewBotListResult> {
    await this.requireInWorkspace(props);
    await this.bots.replace({
      workspaceId: props.workspaceId,
      connectionId: props.connectionId,
      logins: props.logins,
    });

    return { logins: props.logins, saved: true };
  }

  private async requireInWorkspace(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<void> {
    if (!(await this.connections.inWorkspace(props))) {
      throw new ReviewBotConnectionUnknownError({
        connectionId: props.connectionId,
      });
    }
  }
}
