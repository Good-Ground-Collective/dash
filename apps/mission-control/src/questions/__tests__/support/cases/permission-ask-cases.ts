import { randomUUID } from 'node:crypto';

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
} from 'vitest';
import { z } from 'zod';

import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import {
  type Answered,
  type AskedUnderItem,
  benches,
  type Sender,
  senders,
  sharedPeople,
  SharedQuestionsWorld,
  workspaceB,
} from '#src/questions/__tests__/support/members/shared-questions-world.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const refusal = {
  statusCode: 403,
  body: {
    statusCode: 403,
    code: 'PERMISSION_ASK_NOT_YOURS',
    error: 'Forbidden',
    message:
      'Only the agent’s owner or whoever started this work can answer this permission ask.',
  },
};

const listSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      asks: z.array(z.object({ mayAnswer: z.boolean().optional() })).optional(),
    }),
  ),
});

/**
 * Who may answer a permission ask of Ada’s bench: Ada, who paired it, and Grace, who started the chat
 * whose session asked, but not their colleague Noor.
 */
export class PermissionAskCases {
  private store: AgentQuestionsDatabase | undefined;
  private world: SharedQuestionsWorld | undefined;

  private answering(): void {
    it.each([
      { name: 'the agent’s owner', sender: senders.ada },
      { name: 'whoever started the work', sender: senders.grace },
    ])('is answered by $name', async ({ sender }) => {
      const asked = await this.askedInGracesChat();

      const response = await this.decide(sender, asked, 'allow');

      expect(response.statusCode).toBe(200);
      await expect(this.stored(asked)).resolves.toMatchObject({
        status: 'answered',
        answeredByUserId: sender.userId,
      });
    });

    it('is open to the owner alone when its session runs no task', async () => {
      const asked = await this.asked();

      const colleague = await this.decide(senders.grace, asked, 'allow');
      const owner = await this.decide(senders.ada, asked, 'allow');

      expect(colleague).toEqual(refusal);
      expect(owner.statusCode).toBe(200);
    });

    it('leaves a plain question of the same session open to any member', async () => {
      const asked = await this.required().ask();
      await this.startedBy(sharedPeople.grace, asked.sessionId);

      const response = await this.required().answer(senders.noor, asked);

      expect(response.statusCode).toBe(200);
    });
  }

  private refusing(): void {
    it.each(['allow', 'deny'] as const)(
      'refuses a colleague’s %s with nothing stored, kept or published',
      async (behavior) => {
        const asked = await this.askedInGracesChat();

        const response = await this.decide(senders.noor, asked, behavior);

        expect(response).toEqual(refusal);
        await expect(this.stored(asked)).resolves.toMatchObject({
          status: 'open',
          answer: null,
          answeredByUserId: null,
        });
        await expect(
          this.required().store.database.system.select().from(missionNoteTable),
        ).resolves.toEqual([]);
        expect(this.required().published).toEqual([]);
      },
    );
  }

  private keepingOut(): void {
    it('refuses a starter who has left the workspace', async () => {
      const asked = await this.askedInGracesChat();
      await this.required()
        .store.database.system.delete(workspaceMemberTable)
        .where(
          and(
            eq(workspaceMemberTable.workspaceId, foundingWorkspaceId),
            eq(workspaceMemberTable.userId, sharedPeople.grace),
          ),
        );

      const response = await this.decide(senders.grace, asked, 'allow');

      expect(response).toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
      await expect(this.stored(asked)).resolves.toMatchObject({
        status: 'open',
      });
    });

    it('answers a member of another workspace exactly as an unknown id does', async () => {
      const asked = await this.askedInGracesChat();
      const stranger = { userId: sharedPeople.bea, workspaceId: workspaceB };

      const refused = await this.decide(stranger, asked, 'allow');
      const unknown = await this.decide(
        stranger,
        { ...asked, itemId: randomUUID(), questionId: randomUUID() },
        'allow',
      );

      expect(refused).toEqual(unknown);
      expect(refused.statusCode).toBe(404);
    });

    it('cannot be dismissed by a colleague while it is open', async () => {
      const asked = await this.askedInGracesChat();

      const response = await this.required().dismiss(
        senders.noor,
        asked.itemId,
      );

      expect(response).toMatchObject({
        statusCode: 409,
        body: { code: 'NEEDS_YOU_ITEM_ASKED' },
      });
      await expect(this.required().listed(senders.ada)).resolves.toEqual([
        asked.itemId,
      ]);
      await expect(this.stored(asked)).resolves.toMatchObject({
        status: 'open',
      });
    });
  }

  private reading(): void {
    it.each([
      { name: 'the owner', sender: senders.ada, mayAnswer: true },
      { name: 'the starter', sender: senders.grace, mayAnswer: true },
      { name: 'a colleague', sender: senders.noor, mayAnswer: false },
    ])(
      'tells $name whether they may answer, on the question and in the list',
      async ({ sender, mayAnswer }) => {
        const asked = await this.askedInGracesChat();

        const read = await this.required().read(sender, asked.questionId);
        const listed = await this.required().list(sender);

        expect(read).toMatchObject({ statusCode: 200, body: { mayAnswer } });
        expect(listSchema.parse(listed.body).items).toEqual([
          { id: asked.itemId, asks: [{ mayAnswer }] },
        ]);
      },
    );

    it('leaves a plain question unmarked in the list and answerable on its own', async () => {
      const asked = await this.required().ask();

      const read = await this.required().read(senders.noor, asked.questionId);
      const listed = await this.required().list(senders.noor);

      expect(read.body).toMatchObject({ mayAnswer: true });
      expect(listSchema.parse(listed.body).items).toEqual([
        { id: asked.itemId, asks: [{}] },
      ]);
    });
  }

  private required(): SharedQuestionsWorld {
    if (this.world === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return this.world;
  }

  private asked(): Promise<AskedUnderItem> {
    const message = AgentQuestionFixtures.permissionMessage();
    for (const question of message.payload.questions) {
      question.keepDecision = true;
    }
    return this.required().ask('founding', message);
  }

  private async askedInGracesChat(): Promise<AskedUnderItem> {
    const asked = await this.asked();
    await this.startedBy(sharedPeople.grace, asked.sessionId);
    return asked;
  }

  private decide(
    sender: Sender,
    asked: AskedUnderItem,
    behavior: 'allow' | 'deny',
  ): Promise<Answered> {
    return this.required().decide(sender, asked, behavior);
  }

  private stored(asked: AskedUnderItem) {
    return this.required().store.questions.find(asked.questionId);
  }

  private async startedBy(userId: string, sessionId: string): Promise<void> {
    const { system } = this.required().store.database;
    const [thread] = await system
      .insert(researchThreadTable)
      .values({
        workspaceId: foundingWorkspaceId,
        ownerUserId: userId,
        title: 'Cache',
      })
      .returning();
    await system.insert(taskTable).values({
      workspaceId: foundingWorkspaceId,
      threadId: z.uuid().parse(thread?.id),
      origin: 'new',
      ownerUserId: userId,
      serviceProfileId: benches.founding,
      benchName: 'Studio Mac',
      kind: 'chat',
      question: 'Add a cache',
      state: 'waiting_on_you',
      sessionId,
    });
  }

  static define(): void {
    const databaseUrl = inject('databaseUrl');
    describe.skipIf(databaseUrl === null)('A permission ask', () => {
      const cases = new PermissionAskCases();
      beforeAll(async () => {
        if (databaseUrl !== null) {
          cases.store = await AgentQuestionsDatabase.open({
            serverUrl: databaseUrl,
            name: 'dash_test_permission_asks',
          });
        }
      });
      beforeEach(async () => {
        if (databaseUrl !== null) {
          cases.world = await SharedQuestionsWorld.start({
            store: AgentQuestionsDatabase.required(cases.store),
          });
        }
      });
      afterEach(async () => {
        await cases.world?.stop();
      });
      afterAll(async () => {
        await cases.store?.close();
      });

      cases.answering();
      cases.refusing();
      cases.keepingOut();
      cases.reading();
    });
  }
}
