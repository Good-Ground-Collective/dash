import { describe, expect, it } from 'vitest';

import {
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import { InMemoryGithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/__tests__/support/in-memory-github-connection-workspaces.ts';
import { InMemoryReviewBots } from '#src/github-feed/repositories/review-bots/__tests__/support/in-memory-review-bots.ts';
import { SeededReviewBotLists } from '#src/github-feed/services/review-bot-lists/review-bot-lists.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

class Lists {
  static of() {
    const records = new InMemoryGithubRecords().add(
      GithubFeedFixtures.target(),
    );
    return new SeededReviewBotLists({
      bots: new InMemoryReviewBots(),
      connections: new InMemoryGithubConnectionWorkspaces({ records }),
      seedLogin: 'seed-review-bot',
    });
  }
}

describe('SeededReviewBotLists', () => {
  it('gives a connection with no saved list the seed login and one with a saved list its own', async () => {
    const lists = Lists.of();
    await lists.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      logins: ['acme-review-bot'],
    });

    const byConnection = await lists.forConnections({
      workspaceId: foundingWorkspaceId,
      connectionIds: [ownedId, guestId],
    });

    expect(byConnection).toEqual(
      new Map([
        [ownedId, ['acme-review-bot']],
        [guestId, ['seed-review-bot']],
      ]),
    );
  });

  it('keeps a saved empty list empty', async () => {
    const lists = Lists.of();
    await lists.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      logins: [],
    });

    expect(
      await lists.forConnections({
        workspaceId: foundingWorkspaceId,
        connectionIds: [ownedId],
      }),
    ).toEqual(new Map([[ownedId, []]]));
  });

  it('reports whether the list is the connection’s own', async () => {
    const lists = Lists.of();
    const unsaved = await lists.read({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
    });
    await lists.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
      logins: ['acme-review-bot'],
    });
    const saved = await lists.read({
      workspaceId: foundingWorkspaceId,
      connectionId: ownedId,
    });

    expect(unsaved).toEqual({ logins: ['seed-review-bot'], saved: false });
    expect(saved).toEqual({ logins: ['acme-review-bot'], saved: true });
  });
});
