import { randomUUID } from 'node:crypto';

import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import {
  adaId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

export const otherWorkspaceId = 'e0000000-0000-4000-8000-0000000000cc';
/** The service account of Ada's that reports every seeded item. */
export const reportingBenchId = 'e0000000-0000-4000-8000-0000000000dd';

/** Each workspace to read from, the founding one and another. */
export const viewedWorkspaces = [
  { here: 'the founding workspace', viewing: foundingWorkspaceId },
  { here: 'another workspace', viewing: otherWorkspaceId },
];

/** The service account of the other workspace, which its artifact is made by. */
const otherBenchId = 'e0000000-0000-4000-8000-0000000000de';

const epoch = new Date(0);

/** The items a test put in one workspace, one of each kind a member is listed. */
interface Seeded {
  agent: string;
  majorBreak: string;
  card: string;
}

const twoWorkspaceItemsPropsSchema = z.object({
  store: z.custom<GithubRecordsDatabase>(),
});

/** Ada's Needs you items in the founding workspace and in another one, in Postgres. */
export class TwoWorkspaceItems {
  private readonly store: GithubRecordsDatabase;
  private readonly seeded = new Map<string, Seeded>();

  constructor(props: z.input<typeof twoWorkspaceItemsPropsSchema>) {
    this.store = twoWorkspaceItemsPropsSchema.parse(props).store;
  }

  /** Empties what an earlier test left, then seeds both workspaces. */
  async reset(): Promise<void> {
    const { system } = this.store.database;
    await system.delete(needsYouItemTable);
    await system.delete(artifactTable);
    const benchIds = [reportingBenchId, otherBenchId];
    await system
      .delete(serviceProfileTable)
      .where(inArray(serviceProfileTable.principalId, benchIds));
    await system.delete(userTable).where(inArray(userTable.id, benchIds));
    await system
      .delete(workspaceTable)
      .where(eq(workspaceTable.id, otherWorkspaceId));
    await this.store.reset();
    await system
      .insert(workspaceTable)
      .values({ id: otherWorkspaceId, name: 'Another workspace' });
    await system.insert(userTable).values([
      { id: reportingBenchId, name: 'Bench', email: 'bench@example.com' },
      { id: otherBenchId, name: 'Other bench', email: 'other@example.com' },
    ]);
    await system.insert(serviceProfileTable).values([
      {
        principalId: reportingBenchId,
        ownerUserId: adaId,
        workspaceId: foundingWorkspaceId,
        description: 'A synthetic bench',
      },
      {
        principalId: otherBenchId,
        ownerUserId: adaId,
        workspaceId: otherWorkspaceId,
        description: 'A bench of the other workspace',
      },
    ]);
    for (const workspaceId of [foundingWorkspaceId, otherWorkspaceId]) {
      this.seeded.set(workspaceId, await this.seed(workspaceId));
    }
  }

  in(workspaceId: string): Seeded {
    const found = this.seeded.get(workspaceId);
    if (found === undefined) {
      throw new TypeError('Nothing was seeded there');
    }
    return found;
  }

  async listed(workspaceId: string): Promise<string[]> {
    const { needsYou } = this.store;
    const items = await needsYou.listOpen({ userId: adaId, workspaceId });
    return items.map(({ id }) => id).toSorted();
  }

  private async seed(workspaceId: string): Promise<Seeded> {
    return {
      agent: await this.askAgent(workspaceId),
      majorBreak: await this.breakBuild(workspaceId),
      card: await this.openCard(workspaceId),
    };
  }

  private async askAgent(workspaceId: string): Promise<string> {
    const { needsYou } = this.store;
    const agent = await needsYou.open({
      workspaceId,
      reportedBy: reportingBenchId,
      sessionId: workspaceId,
      agentId: null,
      question: { text: 'Which database?' },
      kind: 'needs_input',
    });
    return agent?.id ?? '';
  }

  private async breakBuild(workspaceId: string): Promise<string> {
    const { database, needsYou } = this.store;
    const connectionId =
      workspaceId === foundingWorkspaceId
        ? ownedId
        : await SeededConnection.in(database, {
            workspaceId,
            provider: 'github',
            kind: 'guest',
            accountExternalId: '7',
            accountLogin: 'elsewhere',
            accountKind: 'user',
            accountUrl: 'https://github.com/elsewhere',
          });
    const { opened } = await needsYou.replaceMajorBreaks({
      workspaceId,
      userId: adaId,
      connectionId,
      broken: [
        {
          repository: 'acme/app',
          workflow: 'Deploy',
          branch: 'main',
          runNumber: 1,
          runUrl: 'https://github.com/acme/app/actions/runs/1',
          ranAt: new Date(),
        },
      ],
      isOver: () => false,
      idleBefore: epoch,
    });
    return opened[0]?.id ?? '';
  }

  private async openCard(workspaceId: string): Promise<string> {
    const { database } = this.store;
    const artifactId = randomUUID();
    await database.system.insert(artifactTable).values({
      id: artifactId,
      serviceProfileId:
        workspaceId === foundingWorkspaceId ? reportingBenchId : otherBenchId,
      workspaceId,
      sessionId: workspaceId,
      title: 'Mockup',
      kind: 'html',
      latestVersion: 1,
    });
    await database.system.insert(artifactVersionTable).values({
      id: randomUUID(),
      artifactId,
      version: 1,
      title: 'Mockup',
      kind: 'html',
      audience: 'owner',
      widths: ['compact'],
      variants: [],
      status: 'accepted',
    });
    const [card] = await database.system
      .insert(needsYouItemTable)
      .values({
        workspaceId,
        kind: 'artifact_to_look_at',
        ownerUserId: adaId,
        artifactId,
      })
      .returning({ id: needsYouItemTable.id });
    return card?.id ?? '';
  }
}
