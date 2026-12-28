import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import {
  sessionTable,
  userTable,
} from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { SeededWorkspaceData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-workspace-data.ts';

const colleagueId = '00000000-0000-4000-8000-00000000000b';
const leaverId = '00000000-0000-4000-8000-00000000000c';

/** Each column through which a person holds something their workspace shares. */
const sharedColumns = [
  ['agent_profile', 'owner_user_id'],
  ['artifact_comment', 'author_user_id'],
  ['bench_command', 'requested_by_user_id'],
  ['connection_github_guest_credential', 'connected_by'],
  ['connection_jira_credential', 'connected_by'],
  ['mission_stop', 'requested_by_user_id'],
  ['research_thread', 'owner_user_id'],
  ['task_image', 'owner_user_id'],
  ['task', 'owner_user_id'],
] as const;

/** What deleting a person's account may not take with it. */
export class SharedWorkCases {
  static define(deployment: () => InviteDeployment): void {
    describe('deleting a person’s account', () => {
      SharedWorkCases.refusedForAStarter(deployment);
      SharedWorkCases.refusedWhileNamed(deployment);
      SharedWorkCases.allowedWithOnlyTheirOwnRows(deployment);
    });
  }

  private static refusedForAStarter(deployment: () => InviteDeployment): void {
    it('is refused for a starter whose thread holds a colleague’s message, and loses nothing', async () => {
      const { system, ownerId } = await SharedWorkCases.seeded(deployment());
      const held = () =>
        system.execute(
          sql`select research_thread.owner_user_id as "starterId", task_chat_message.author_user_id as "writerId", task_chat_message.text
              from research_thread
              join task on task.thread_id = research_thread.id
              join task_chat_message on task_chat_message.task_id = task.id`,
        );

      await system.delete(userTable).where(eq(userTable.kind, 'service'));
      for (const [table, column] of sharedColumns) {
        if (table !== 'research_thread') {
          await system.execute(
            sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${colleagueId}`,
          );
        }
      }

      await expect(
        SharedWorkCases.deletePerson(deployment(), ownerId),
      ).rejects.toMatchObject({
        cause: { constraint: 'research_thread_owner_user_id_user_id_fk' },
      });

      await expect(held()).resolves.toMatchObject({
        rows: [{ starterId: ownerId, writerId: colleagueId, text: 'Go on' }],
      });
    });
  }

  private static refusedWhileNamed(deployment: () => InviteDeployment): void {
    it.each(sharedColumns)(
      'is refused while %s.%s names them',
      async (table, column) => {
        const { system } = await SharedWorkCases.seeded(deployment());
        await system.execute(
          sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${leaverId}`,
        );

        await expect(
          SharedWorkCases.deletePerson(deployment(), leaverId),
        ).rejects.toMatchObject({
          cause: { constraint: `${table}_${column}_user_id_fk` },
        });
      },
    );
  }

  private static allowedWithOnlyTheirOwnRows(
    deployment: () => InviteDeployment,
  ): void {
    it('works for someone who has only rows of their own', async () => {
      const { system } = await SharedWorkCases.seeded(deployment());
      await system.insert(claudeTokenTable).values({
        id: crypto.randomUUID(),
        ownerUserId: leaverId,
        label: 'Laptop',
        sealedToken: 'sealed',
        lastFour: 'AAAA',
      });
      await system.insert(sessionTable).values({
        userId: leaverId,
        token: 'leaver',
        expiresAt: new Date(),
      });

      await SharedWorkCases.deletePerson(deployment(), leaverId);

      expect(await system.$count(userTable, eq(userTable.id, leaverId))).toBe(
        0,
      );
    });
  }

  /** One seeded workspace, and two more people with no part in it. */
  private static async seeded(deployment: InviteDeployment) {
    const { system } = deployment.database;
    const ownerId = await deployment.personId('ada@example.com');
    await system.insert(userTable).values([
      { id: colleagueId, name: 'Linus', email: 'linus@example.com' },
      { id: leaverId, name: 'Margaret', email: 'margaret@example.com' },
    ]);
    const data = new SeededWorkspaceData({
      tag: 'a',
      ownerId,
      memberId: colleagueId,
    });
    for (const statement of data.statements()) {
      await system.execute(sql.raw(statement));
    }
    return { system, ownerId };
  }

  private static async deletePerson(
    deployment: InviteDeployment,
    id: string,
  ): Promise<void> {
    await deployment.database.system
      .delete(userTable)
      .where(eq(userTable.id, id));
  }
}
