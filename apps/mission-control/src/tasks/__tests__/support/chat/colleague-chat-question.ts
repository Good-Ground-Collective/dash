import { z } from 'zod';

import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { InMemoryPersonNames } from '#src/auth/__tests__/support/people/in-memory-person-names.ts';
import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import { StoredQuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { InMemoryAgentQuestionIntake } from '#src/questions/__tests__/support/in-memory-agent-question-intake.ts';
import { InMemoryAgentQuestionSettlement } from '#src/questions/__tests__/support/in-memory-agent-question-settlement.ts';
import { PersonQuestionRoutes } from '#src/questions/exposures/person-question-routes/person-question-routes.ts';
import { BenchTaskEnvelopes } from '#src/tasks/__tests__/support/bench/bench-task-envelopes.ts';
import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const sessionId = 'session-grace-chat';

const claimedSchema = z.object({
  payload: z.object({ claimId: z.string() }),
});

/** The question the agent of a chat asked, and the app that serves the routes people read and answer it through. */
export interface AskedChatQuestion {
  app: ZodFastifyInstance;
  questionId: string;
  itemId: string;
}

/** A chat Grace started on the bench Ada paired, and what its agent asked in it. */
export class ColleagueChatQuestion {
  /** Ada pairs the desk bench, Grace starts a chat on it, and the bench claims it and reports its session. */
  static async runningChat(
    harness: TasksHarness,
  ): Promise<{ benchId: string; taskId: string }> {
    const benchId = await harness.pairBench({ benchId: 'desk' });
    await harness.reportChat(benchId);
    const started = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { kind: 'chat', question: 'Can you look?', benchId },
      cookie: harness.otherCookie,
    });
    const taskId = harness.createdTaskId(started);

    const { accounts, app } = harness;
    const key = await accounts.auth.serviceAccounts.issueKey({
      context: await accounts.auth.identity.auth.$context,
      workspaceId: foundingWorkspaceId,
      input: { serviceAccountId: benchId },
    });
    const headers = { authorization: `Bearer ${key.secret}` };
    const claimed = await app.inject({
      method: 'POST',
      url: `/api/benches/${benchId}/tasks/${taskId}/claim`,
      headers,
      payload: {},
    });
    const { claimId } = claimedSchema.parse(claimed.json()).payload;
    const reported = await app.inject({
      method: 'POST',
      url: `/api/benches/${benchId}/tasks/${taskId}/updates`,
      headers,
      payload: BenchTaskEnvelopes.update({
        taskId,
        claimId,
        state: 'running',
        sessionId,
      }),
    });
    if (reported.statusCode >= 300) {
      throw new TypeError(`The bench report came to ${reported.statusCode}`);
    }
    return { benchId, taskId };
  }

  /** The agent of the chat asks a question, and the person routes are served over the harness's records. */
  static async asked(props: {
    harness: TasksHarness;
    benchId: string;
    permission?: boolean;
  }): Promise<AskedChatQuestion> {
    const { harness, benchId } = props;
    const { accounts, questions, liveEvents } = harness;
    const items = new InMemoryNeedsYouItems();
    const message =
      props.permission === true
        ? AgentQuestionFixtures.permissionMessage()
        : AgentQuestionFixtures.message();
    message.payload.sessionId = sessionId;
    await new InMemoryAgentQuestionIntake({ questions, items }).intake({
      principalId: benchId,
      workspaceId: foundingWorkspaceId,
      message,
    });
    questions.knowReporter({
      principalId: benchId,
      workspaceId: foundingWorkspaceId,
      name: 'desk',
    });
    const asked = await questions.find(message.id);

    const routes = new PersonQuestionRoutes({
      questions,
      links: questions,
      items,
      settlement: new InMemoryAgentQuestionSettlement({ questions, items }),
      principals: accounts.repository,
      people: new InMemoryPersonNames({ users: accounts.tables.user }),
      liveEvents,
      decisions: new StoredQuestionDecisions({
        notes: new InMemoryMissionNotes(),
        liveEvents,
      }),
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      starters: harness.world.starters,
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [{ plugin: async (server) => routes.register(server) }],
    }).build();
    return {
      app,
      questionId: message.id,
      itemId: z.uuid().parse(asked?.needsYouItemId),
    };
  }
}
