import { eq } from 'drizzle-orm';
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

import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import { LiveNeedsYouPushBridge } from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { AnswerRendezvous } from '#src/questions/__tests__/support/members/answer-rendezvous.ts';
import {
  benches,
  senders,
  sharedPeople,
  SharedQuestionsWorld,
} from '#src/questions/__tests__/support/members/shared-questions-world.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const rounds = 5;

/** The world and the answer rendezvous of the test that is running. */
interface SettlingSubject {
  world(): SharedQuestionsWorld;
  rendezvous(): AnswerRendezvous;
}

/** Members of one workspace settling the same question, on Postgres, skipped when there is no database. */
export class SharedQuestionSettlingCases {
  static define(): void {
    const databaseUrl = inject('databaseUrl');
    let store: AgentQuestionsDatabase | undefined;
    let world: SharedQuestionsWorld;
    let rendezvous: AnswerRendezvous;
    const subject: SettlingSubject = {
      world: () => world,
      rendezvous: () => rendezvous,
    };

    describe('Members settling one question', () => {
      beforeAll(async () => {
        if (databaseUrl !== null) {
          store = await AgentQuestionsDatabase.open({
            serverUrl: databaseUrl,
            name: 'dash_test_shared_settling',
          });
        }
      });

      beforeEach(async () => {
        rendezvous = new AnswerRendezvous();
        if (databaseUrl !== null) {
          const opened = AgentQuestionsDatabase.required(store);
          world = await SharedQuestionsWorld.start({
            store: opened,
            links: {
              findLinked: async (props) => {
                const found = await opened.links.findLinked(props);
                await rendezvous.arrive();
                return found;
              },
            },
          });
        }
      });

      afterEach(async () => {
        if (databaseUrl !== null) await world.stop();
      });

      afterAll(async () => {
        await store?.close();
      });

      SharedQuestionSettlingCases.twoMembersAnsweringAtOnce(subject);
      SharedQuestionSettlingCases.answerRacingDismissal(subject);
      SharedQuestionSettlingCases.colleagueClearingItem(subject);
      SharedQuestionSettlingCases.colleagueDismissingRequest(subject);
      SharedQuestionSettlingCases.departedStarter(subject);
    });
  }

  private static twoMembersAnsweringAtOnce(subject: SettlingSubject): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'Two members answering at once',
      () => {
        it('stores, delivers, keeps and announces one answer', async () => {
          subject.rendezvous().holding = true;
          for (let round = 0; round < rounds; round += 1) {
            subject.world().published.length = 0;
            const asked = await subject
              .world()
              .ask(
                'founding',
                AgentQuestionFixtures.messageWithLinksAndKeepDecision(),
              );

            const both = await Promise.all([
              subject.world().answer(senders.grace, asked, ['In memory']),
              subject.world().answer(senders.noor, asked, ['On disk']),
            ]);

            const [won, lost] = both.toSorted(
              (a, b) => a.statusCode - b.statusCode,
            );
            const stored = await subject
              .world()
              .store.questions.find(asked.questionId);
            expect([won?.statusCode, lost?.statusCode]).toEqual([200, 409]);
            expect(stored?.answer).toEqual(won?.body);
            expect(lost?.body).toMatchObject({
              code: 'QUESTION_CLOSED',
              closed: { answers: stored?.answer?.payload.answers },
            });
            const delivered = await subject
              .world()
              .store.questions.claimAnswered(
                benches.founding,
                foundingWorkspaceId,
              );
            expect(
              delivered.filter(({ id }) => id === asked.questionId),
            ).toHaveLength(1);
            expect(
              await subject
                .world()
                .store.database.system.select()
                .from(missionNoteTable)
                .where(eq(missionNoteTable.questionId, asked.questionId)),
            ).toHaveLength(1);
            expect(subject.world().eventsOf('question.closed')).toHaveLength(2);
            expect(subject.world().eventsOf('needs-you.resolved')).toHaveLength(
              2,
            );
          }
        });
      },
    );
  }

  private static answerRacingDismissal(subject: SettlingSubject): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'An answer racing a dismissal',
      () => {
        it('stores the answer once and leaves the item resolved', async () => {
          for (let round = 0; round < rounds; round += 1) {
            const asked = await subject.world().ask();

            const [answered, dismissed] = await Promise.all([
              subject.world().answer(senders.grace, asked),
              subject.world().dismiss(senders.noor, asked.itemId),
            ]);

            expect(answered.statusCode).toBe(200);
            expect([200, 409]).toContain(dismissed.statusCode);
            expect(
              await subject.world().store.questions.find(asked.questionId),
            ).toMatchObject({
              status: 'answered',
              answer: answered.body,
            });
            expect(
              await subject.world().resolvedAt(asked.itemId),
            ).not.toBeNull();
          }
        });
      },
    );
  }

  private static colleagueClearingItem(subject: SettlingSubject): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'A colleague clearing an item',
      () => {
        it('tells the owner and the colleague, and clears the owner’s push', async () => {
          const clear = vi.fn(async () => {});
          const bridge = new LiveNeedsYouPushBridge({
            liveEvents: subject.world().liveEvents,
            workflows: { clear, deliver: vi.fn(async () => {}) },
            webOrigin: 'https://dash.example.com',
          });
          bridge.start();
          bridge.release();
          const answered = await subject.world().ask();
          const dismissed = await subject.world().ask();
          await subject
            .world()
            .store.questions.close(
              dismissed.questionId,
              'withdrawn',
              'terminal',
            );

          await subject.world().answer(senders.grace, answered);
          await subject.world().dismiss(senders.grace, dismissed.itemId);

          const audiences = [sharedPeople.ada, sharedPeople.grace].map(
            (userId) => ({
              kind: 'person',
              userId,
              workspaceId: foundingWorkspaceId,
            }),
          );
          expect(
            subject
              .world()
              .eventsOf('question.closed')
              .map((e) => e.audience),
          ).toEqual(audiences);
          expect(
            subject
              .world()
              .eventsOf('needs-you.resolved')
              .map((e) => e.audience),
          ).toEqual([...audiences, ...audiences]);
          await vi.waitFor(() => {
            expect(clear).toHaveBeenCalledWith({
              userId: sharedPeople.ada,
              collapseIds: [answered.questionId],
              key: `question:${answered.questionId}`,
            });
            expect(clear).toHaveBeenCalledWith({
              userId: sharedPeople.ada,
              collapseIds: [dismissed.itemId],
              key: dismissed.itemId,
            });
          });
        });
      },
    );
  }

  private static colleagueDismissingRequest(subject: SettlingSubject): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'A colleague dismissing a request',
      () => {
        it('lets the agent’s next, different request open for the owner and the colleague', async () => {
          const asked = await subject.world().ask();
          await subject
            .world()
            .store.questions.close(asked.questionId, 'withdrawn', 'terminal');
          await subject.world().dismiss(senders.grace, asked.itemId);
          const request = {
            reportedBy: benches.founding,
            sessionId: asked.sessionId,
            agentId: null,
            question: { text: 'Which cache?' },
          };

          const superseded = await subject.world().items.resolveDismissed({
            transaction: subject.world().store.database.system,
            ...request,
            userId: sharedPeople.ada,
          });
          const opened = await subject.world().items.open({
            ...request,
            kind: 'needs_input',
            workspaceId: foundingWorkspaceId,
          });

          const next = [opened?.id];
          expect(superseded.map(({ id }) => id)).toEqual([asked.itemId]);
          expect(await subject.world().listed(senders.ada)).toEqual(next);
          expect(await subject.world().listed(senders.grace)).toEqual(next);
        });
      },
    );
  }

  private static departedStarter(subject: SettlingSubject): void {
    describe.skipIf(inject('databaseUrl') === null)(
      'A task whose starter has left the workspace',
      () => {
        it('still takes a colleague’s answer to its session’s question', async () => {
          const asked = await subject.world().ask();
          const [thread] = await subject
            .world()
            .store.database.system.insert(researchThreadTable)
            .values({
              workspaceId: foundingWorkspaceId,
              ownerUserId: sharedPeople.bea,
              title: 'Cache',
            })
            .returning();
          await subject
            .world()
            .store.database.system.insert(taskTable)
            .values({
              workspaceId: foundingWorkspaceId,
              threadId: thread?.id ?? '',
              origin: 'new',
              ownerUserId: sharedPeople.bea,
              serviceProfileId: benches.founding,
              benchName: 'Studio Mac',
              kind: 'chat',
              question: 'Add a cache',
              state: 'waiting_on_you',
              sessionId: asked.sessionId,
            });

          const response = await subject.world().answer(senders.grace, asked);

          expect(response.statusCode).toBe(200);
        });
      },
    );
  }
}
