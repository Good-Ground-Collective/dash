import { randomUUID } from 'node:crypto';

import type { InjectOptions } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { NeedsYouRoutes } from '#src/agents/exposures/needs-you/needs-you-routes.ts';
import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { DrizzlePersonNames } from '#src/auth/repositories/person-names/person-names.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DrizzleMissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import { StoredQuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { PersonQuestionRoutes } from '#src/questions/exposures/person-question-routes/person-question-routes.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import { DrizzleAgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/**
 * The founding workspace holds Ada, who paired the studio Mac, and their colleagues Grace and
 * Noor. Workspace B holds only Bea, who paired the bench there.
 */
export const sharedPeople = {
  ada: '00000000-0000-4000-8000-0000000000a0',
  grace: '00000000-0000-4000-8000-0000000000a1',
  noor: '00000000-0000-4000-8000-0000000000a2',
  bea: '00000000-0000-4000-8000-0000000000a3',
} as const;

export const workspaceB = '00000000-0000-4000-8000-0000000000c2';

export const benches = {
  founding: '00000000-0000-4000-8000-0000000000b1',
  b: '00000000-0000-4000-8000-0000000000b3',
} as const;

/** Who sends a request, and the workspace their session is acting in. */
export interface Sender {
  userId: string;
  workspaceId: string | null;
}

export const senders = {
  ada: { userId: sharedPeople.ada, workspaceId: foundingWorkspaceId },
  grace: { userId: sharedPeople.grace, workspaceId: foundingWorkspaceId },
  noor: { userId: sharedPeople.noor, workspaceId: foundingWorkspaceId },
  bea: { userId: sharedPeople.bea, workspaceId: workspaceB },
} as const;

/** A question asked under a Needs you item of its own. */
export interface AskedUnderItem {
  itemId: string;
  questionId: string;
  sessionId: string;
}

export interface Answered {
  statusCode: number;
  body: unknown;
}

const sharedQuestionsWorldPropsSchema = z.object({
  store: z.custom<AgentQuestionsDatabase>(),
  items: z.instanceof(DrizzleNeedsYouItemRepository),
  app: z.custom<ZodFastifyInstance>(),
  liveEvents: z.instanceof(InProcessLiveEvents),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
});

/** The person routes over Postgres, with two workspaces and their people. */
export class SharedQuestionsWorld {
  readonly store: AgentQuestionsDatabase;
  readonly items: DrizzleNeedsYouItemRepository;
  readonly liveEvents: InProcessLiveEvents;
  readonly published: LiveEvent[];
  private readonly app: ZodFastifyInstance;

  constructor(props: z.input<typeof sharedQuestionsWorldPropsSchema>) {
    const parsed = sharedQuestionsWorldPropsSchema.parse(props);
    this.store = parsed.store;
    this.items = parsed.items;
    this.app = parsed.app;
    this.liveEvents = parsed.liveEvents;
    this.published = parsed.published;
  }

  /** Stores a question of the founding workspace's bench, or of workspace B's, under an item of its own session. */
  async ask(
    workspace: 'founding' | 'b' = 'founding',
    message = AgentQuestionFixtures.message(),
  ): Promise<AskedUnderItem> {
    const sessionId = `session-${randomUUID()}`;
    const reportedBy = benches[workspace];
    const [item] = await this.store.database.orm
      .insert(needsYouItemTable)
      .values({
        workspaceId:
          workspace === 'founding' ? foundingWorkspaceId : workspaceB,
        reportedBy,
        sessionId,
      })
      .returning({ id: needsYouItemTable.id });
    const itemId = z.uuid().parse(item?.id);
    await this.store.questions.record({
      id: message.id,
      principalId: reportedBy,
      sessionId,
      agentId: null,
      needsYouItemId: itemId,
      message: {
        ...message,
        payload: { ...message.payload, sessionId },
      },
    });
    return { itemId, questionId: message.id, sessionId };
  }

  read(sender: Sender, questionId: string): Promise<Answered> {
    return this.send({
      sender,
      method: 'GET',
      url: `/api/needs-you/${questionId}/question`,
    });
  }

  answer(
    sender: Sender,
    asked: Pick<AskedUnderItem, 'itemId' | 'questionId'>,
    selected: string[] = ['In memory'],
  ): Promise<Answered> {
    return this.send({
      sender,
      method: 'POST',
      url: `/api/needs-you/${asked.itemId}/answer`,
      payload: AgentQuestionFixtures.answerBody(asked.questionId, selected),
    });
  }

  dismiss(sender: Sender, itemId: string): Promise<Answered> {
    return this.send({
      sender,
      method: 'POST',
      url: `/api/needs-you/${itemId}/dismiss`,
    });
  }

  /** The ids of the items Needs you lists for the person. */
  async listed(sender: Sender): Promise<string[]> {
    const items = await this.items.listOpen({
      userId: sender.userId,
      workspaceId: z.uuid().parse(sender.workspaceId),
    });
    return items.map(({ id }) => id);
  }

  /** When the item was resolved, or `null` while it is open. */
  async resolvedAt(itemId: string): Promise<Date | null> {
    const [row] = await this.store.database.orm
      .select({ resolvedAt: needsYouItemTable.resolvedAt })
      .from(needsYouItemTable)
      .where(eq(needsYouItemTable.id, itemId));
    return row?.resolvedAt ?? null;
  }

  /** The events of `type` published so far. */
  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  private async send(props: {
    sender: Sender;
    method: 'GET' | 'POST';
    url: string;
    payload?: string;
  }): Promise<Answered> {
    const headers = {
      origin: harnessWebOrigin,
      'x-person': props.sender.userId,
      'x-workspace': props.sender.workspaceId ?? '',
    };
    const request: InjectOptions = {
      method: props.method,
      url: props.url,
      headers,
    };
    if (props.payload !== undefined) {
      request.headers = { ...headers, 'content-type': 'application/json' };
      request.payload = props.payload;
    }
    const response = await this.app.inject(request);
    return { statusCode: response.statusCode, body: response.json() };
  }

  /** Empties `store` of everything a test made and seeds both workspaces. `links` stands in for the repository that finds the question asked under an item. */
  static async start(props: {
    store: AgentQuestionsDatabase;
    links?: Pick<AgentQuestionLinkRepository, 'findLinked'>;
  }): Promise<SharedQuestionsWorld> {
    const { store } = props;
    await SharedQuestionsWorld.seed(store);

    const { database } = store;
    const items = new DrizzleNeedsYouItemRepository({ database });
    const liveEvents = new InProcessLiveEvents();
    const published: LiveEvent[] = [];
    liveEvents.subscribe((event) => published.push(event));
    const app = await SharedQuestionsWorld.serve({
      store,
      items,
      liveEvents,
      links: props.links ?? store.links,
    });
    return new SharedQuestionsWorld({
      store,
      items,
      app,
      liveEvents,
      published,
    });
  }

  private static serve(props: {
    store: AgentQuestionsDatabase;
    items: DrizzleNeedsYouItemRepository;
    liveEvents: InProcessLiveEvents;
    links: Pick<AgentQuestionLinkRepository, 'findLinked'>;
  }): Promise<ZodFastifyInstance> {
    const { store, items, liveEvents } = props;
    const { database } = store;
    const workspaces = new DrizzleWorkspaceRepository({ database });
    const identity: Pick<Identity, 'session'> = {
      session: async ({ headers }) => ({
        kind: 'user',
        expiresAt: new Date(Date.now() + 60_000),
        principalId: headers.get('x-person') ?? '',
        workspaceId: headers.get('x-workspace') || null,
      }),
    };
    const needsYou = new NeedsYouRoutes({
      items,
      principals: new DrizzleServicePrincipalRepository({ database }),
      liveEvents,
      identity,
      workspaces,
    });
    const questions = new PersonQuestionRoutes({
      questions: store.questions,
      links: props.links,
      items,
      settlement: new DrizzleAgentQuestionSettlementRepository({
        database,
        questions: store.links,
        items,
        questionItems: new DrizzleNeedsYouItemQuestions({ database }),
      }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      people: new DrizzlePersonNames({ database }),
      liveEvents,
      decisions: new StoredQuestionDecisions({
        notes: new DrizzleMissionNoteRepository({ database }),
        liveEvents,
      }),
      identity,
      workspaces,
    });
    return new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        {
          plugin: async (app) => {
            needsYou.register(app);
            questions.register(app);
          },
        },
      ],
    }).build();
  }

  private static async seed(store: AgentQuestionsDatabase): Promise<void> {
    await store.reset();
    const orm = store.database.orm;
    await orm.delete(missionNoteTable);
    await orm
      .insert(workspaceTable)
      .values({ id: workspaceB, name: 'Workspace B' })
      .onConflictDoNothing();
    await orm.insert(userTable).values([
      { id: sharedPeople.noor, name: 'Noor', email: 'noor@example.com' },
      { id: sharedPeople.bea, name: 'Bea', email: 'bea@example.com' },
      { id: benches.b, name: 'Bea’s Mac', email: 'bea-mac@example.com' },
    ]);
    await orm.insert(serviceProfileTable).values({
      principalId: benches.b,
      ownerUserId: sharedPeople.bea,
      workspaceId: workspaceB,
      benchId: 'bea-mac',
      description: 'The other desk',
    });
    await orm.insert(workspaceMemberTable).values([
      ...[sharedPeople.ada, sharedPeople.grace, sharedPeople.noor].map(
        (userId) => ({
          workspaceId: foundingWorkspaceId,
          userId,
          role: 'member' as const,
        }),
      ),
      { workspaceId: workspaceB, userId: sharedPeople.bea, role: 'owner' },
    ]);
  }
}
