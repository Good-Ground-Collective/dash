import { expect, it } from 'vitest';

import { needsYouItemsSchema } from '#src/agents/contracts/needs-you-item.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { DepartureScene } from '#src/workspaces/__tests__/support/memberships/departure-scene.ts';

const benchId = 'e0000000-0000-4000-8000-0000000000dd';

/** What Needs you lists for someone who leaves a workspace, and again once they are back. */
export class MembershipNeedsYouCases {
  static define(deployment: () => InviteDeployment): void {
    it.each(['removed', 'left'] as const)(
      'lists nothing of the workspace to a member who is %s, and all of it again after a rejoin',
      async (how) => {
        const scene = await DepartureScene.set(deployment());
        const opened = await MembershipNeedsYouCases.open(deployment(), scene);
        const listed = () =>
          MembershipNeedsYouCases.listed(deployment(), scene);
        await expect(listed()).resolves.toEqual(opened);

        await scene.depart(how);
        const elsewhere = await MembershipNeedsYouCases.elsewhere(
          deployment(),
          scene,
        );
        await deployment().switch({
          browser: scene.grace,
          workspaceId: elsewhere,
        });

        await expect(listed()).resolves.toEqual([]);
        await deployment().workspaces.addMember({
          workspaceId: scene.workspaceId,
          userId: scene.graceId,
          role: 'member',
        });
        await deployment().switch({
          browser: scene.grace,
          workspaceId: scene.workspaceId,
        });
        await expect(listed()).resolves.toEqual(opened);
      },
    );
  }

  /** A question from a bench of Grace's and a mention of them, both in the shared workspace. */
  private static async open(
    deployment: InviteDeployment,
    scene: DepartureScene,
  ): Promise<string[]> {
    const { database } = deployment;
    const { workspaceId, graceId } = scene;
    await database.system
      .insert(userTable)
      .values({ id: benchId, name: 'Bench', email: 'bench@example.com' });
    await database.system.insert(serviceProfileTable).values({
      principalId: benchId,
      ownerUserId: graceId,
      workspaceId,
      description: 'A synthetic bench',
    });

    const question = await new DrizzleNeedsYouItemRepository({
      database,
      thumbnailOrigin: null,
    }).open({
      workspaceId,
      reportedBy: benchId,
      sessionId: 'session-1',
      agentId: null,
      question: { text: 'Which database?' },
      kind: 'needs_input',
    });
    const [mention] = await database.system
      .insert(needsYouItemTable)
      .values({
        workspaceId,
        kind: 'mention',
        ownerUserId: graceId,
        mentionProvider: 'github',
        mentionExternalId: 'IC_1',
        mentionAuthor: 'ada',
        mentionExcerpt: 'Look',
        mentionUrl: 'https://github.com/acme/app/issues/1',
        mentionSubject: 'Issue',
        mentionUrgency: 3,
      })
      .returning({ id: needsYouItemTable.id });
    return [question!.id, mention!.id].toSorted();
  }

  private static async listed(
    deployment: InviteDeployment,
    scene: DepartureScene,
  ): Promise<string[]> {
    const answer = await deployment.call({
      method: 'GET',
      url: '/api/needs-you',
      browser: scene.grace,
    });
    return needsYouItemsSchema
      .parse(answer.body)
      .items.map(({ id }) => id)
      .toSorted();
  }

  private static async elsewhere(
    deployment: InviteDeployment,
    scene: DepartureScene,
  ): Promise<string> {
    const [own] = await deployment.workspaces.listForPerson({
      userId: scene.graceId,
    });
    return own!.id;
  }
}
