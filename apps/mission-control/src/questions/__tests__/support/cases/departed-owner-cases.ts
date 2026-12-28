import { and, eq } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { MembershipCheckedDelivery } from '#src/live/services/membership-checked-delivery/membership-checked-delivery.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import {
  senders,
  sharedPeople,
  SharedQuestionsWorld,
} from '#src/questions/__tests__/support/members/shared-questions-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** The events a person’s live stream gets while a colleague answers, once the agent’s owner may have left the workspace. */
export class DepartedOwnerCases {
  static define(): void {
    const databaseUrl = inject('databaseUrl');
    let store: AgentQuestionsDatabase | undefined;
    let world: SharedQuestionsWorld;

    describe.skipIf(databaseUrl === null)(
      'A colleague’s answer on the agent owner’s live stream',
      () => {
        beforeAll(async () => {
          if (databaseUrl !== null) {
            store = await AgentQuestionsDatabase.open({
              serverUrl: databaseUrl,
              name: 'dash_test_departed_owner',
            });
          }
        });
        beforeEach(async () => {
          world = await SharedQuestionsWorld.start({
            store: AgentQuestionsDatabase.required(store),
          });
        });
        afterEach(async () => {
          await world.stop();
        });
        afterAll(async () => {
          await store?.close();
        });

        it('reaches the owner while they are a member', async () => {
          const ada = DepartedOwnerCases.stream(world, sharedPeople.ada);

          await world.answer(senders.grace, await world.ask());

          await vi.waitFor(() => {
            expect(ada).toEqual(['needs-you.resolved', 'question.closed']);
          });
        });

        it('does not reach an owner who has left the workspace', async () => {
          const ada = DepartedOwnerCases.stream(world, sharedPeople.ada);
          const grace = DepartedOwnerCases.stream(world, sharedPeople.grace);
          await DepartedOwnerCases.leave(world, sharedPeople.ada);

          const answered = await world.answer(senders.grace, await world.ask());

          for (const userId of [sharedPeople.ada, sharedPeople.grace]) {
            world.liveEvents.publish({
              type: 'stream.settled',
              audience: { kind: 'person', userId },
              data: null,
            });
          }

          expect(answered.statusCode).toBe(200);
          await vi.waitFor(() => {
            expect(grace).toEqual([
              'needs-you.resolved',
              'question.closed',
              'stream.settled',
            ]);
            expect(ada).toEqual(['stream.settled']);
          });
        });
      },
    );
  }

  /** The types of the events written to a stream of the person’s, in order, as `/events` writes them. */
  private static stream(world: SharedQuestionsWorld, userId: string): string[] {
    const written: string[] = [];
    const delivery = new MembershipCheckedDelivery({
      userId,
      workspaces: new DrizzleWorkspaceRepository({
        database: world.store.database,
      }),
      format: (event) => event.type,
      write: (frame) => written.push(frame),
      unreadBytes: () => 0,
      maxBufferedBytes: 1024,
      overflow: () => written.push('overflow'),
      fail: (error) => written.push(error.message),
    });
    world.liveEvents.subscribe((event) => {
      if (
        event.audience.kind === 'person' &&
        event.audience.userId === userId
      ) {
        delivery.deliver(event);
      }
    });
    return written;
  }

  private static async leave(
    world: SharedQuestionsWorld,
    userId: string,
  ): Promise<void> {
    await world.store.database.system
      .delete(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, foundingWorkspaceId),
          eq(workspaceMemberTable.userId, userId),
        ),
      );
  }
}
