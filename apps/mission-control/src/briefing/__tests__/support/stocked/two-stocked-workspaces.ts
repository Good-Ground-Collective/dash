import type { Activity, TrackerSnapshot } from '@dash/integrations-core';

import { BriefingWorld } from '#src/briefing/__tests__/support/briefing-world.ts';
import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';
import { GithubFeedFixtures } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import {
  adaId,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What one workspace of `TwoStockedWorkspaces` is named after, and the ids its rows take. */
interface Stocking {
  account: string;
  connectionId: string;
  benchPrincipalId: string;
  agentPrincipalId: string;
  dueDate: string;
}

const stockings = new Map<string, Stocking>([
  [
    foundingWorkspaceId,
    {
      account: 'acme',
      connectionId: ownedId,
      benchPrincipalId: '20000000-0000-4000-8000-0000000000a1',
      agentPrincipalId: '20000000-0000-4000-8000-0000000000a2',
      dueDate: '2027-02-02',
    },
  ],
  [
    otherWorkspaceId,
    {
      account: 'zebra',
      connectionId: personalId,
      benchPrincipalId: '20000000-0000-4000-8000-0000000000b1',
      agentPrincipalId: '20000000-0000-4000-8000-0000000000b2',
      dueDate: '2031-03-07',
    },
  ],
]);

/**
 * Ada in the founding workspace and in `otherWorkspaceId`, each holding every section a snapshot
 * has. Everything of the other workspace is named `Zebra`, and its overlay is due on 2031-03-07.
 */
export class TwoStockedWorkspaces {
  static async build(): Promise<BriefingWorld> {
    const world = await TwoStockedWorkspaces.stock(new BriefingWorld(), {
      workspaceId: foundingWorkspaceId,
    });
    return TwoStockedWorkspaces.stock(world, {
      workspaceId: otherWorkspaceId,
    });
  }

  static async stock(
    world: BriefingWorld,
    props: { workspaceId: string },
  ): Promise<BriefingWorld> {
    const { workspaceId } = props;
    const stocking = stockings.get(workspaceId);
    if (stocking === undefined) {
      throw new TypeError(`Nothing to stock ${workspaceId} with`);
    }
    const connection = {
      connectionId: stocking.connectionId,
      workspaceId,
      account: { login: stocking.account, kind: 'organization' as const },
    };

    await world.storeObjectives(
      TwoStockedWorkspaces.named<TrackerSnapshot>(
        ObjectivesFixtures.snapshot(),
        stocking,
      ),
      connection,
    );
    await world.storeGithub(
      TwoStockedWorkspaces.named<Activity>(
        GithubFeedFixtures.activity(),
        stocking,
      ),
      connection,
    );
    await world.overlays.save({
      workspaceId,
      userId: adaId,
      id: 'PVT_docs',
      changes: { dueDate: stocking.dueDate },
    });
    await TwoStockedWorkspaces.addAgents(world, { workspaceId, stocking });

    return world;
  }

  private static async addAgents(
    world: BriefingWorld,
    props: { workspaceId: string; stocking: Stocking },
  ): Promise<void> {
    const { workspaceId, stocking } = props;
    const benchId = `${stocking.account}-mac`;
    const agentName = `${stocking.account}-reviewer`;
    await world.addBench({
      id: stocking.benchPrincipalId,
      benchId,
      workspaceId,
    });
    await world.addAgentAccount({
      id: stocking.agentPrincipalId,
      agentName,
      workspaceId,
    });

    for (const [reportedBy, reporterName] of [
      [stocking.benchPrincipalId, benchId],
      [stocking.agentPrincipalId, agentName],
    ] as const) {
      world.sessions.add(
        StoredAgentSessions.state({
          reportedBy,
          sessionId: `${reporterName}-session`,
          reporterName,
          benchId,
          workspaceId,
          status: 'question',
          summary: `The ${stocking.account} sync`,
          question: {
            text: `Which ${stocking.account} database?`,
            options: [],
          },
          workspace: {
            directory: '/work',
            repository: `${stocking.account}/app`,
            branch: `${stocking.account}-branch`,
          },
        }),
      );
    }
  }

  /** `records` with the stocking's account in place of `acme`, and every title outside `acme` marked. */
  private static named<Records>(records: Records, stocking: Stocking): Records {
    const renamed = JSON.stringify(records).replaceAll(
      'acme',
      stocking.account,
    );
    const marked =
      stocking.account === 'acme'
        ? renamed
        : renamed.replaceAll(/"(title|workflowName)":"/gu, '$&Zebra ');
    // SAFETY: only string values are rewritten, so the parsed value keeps its shape.
    return JSON.parse(marked) as Records;
  }
}
