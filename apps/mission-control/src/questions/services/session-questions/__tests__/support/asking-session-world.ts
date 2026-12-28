import { and, eq, sql } from 'drizzle-orm';

import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { RecordedSessionSummaryRequests } from '#src/agents/__tests__/support/recorded-session-summary-requests.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { agentHeartbeatTable } from '#src/agents/repositories/agent-heartbeats/agent-heartbeats-table.ts';
import { agentSessionTable } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { CallerCheckedAgentHeartbeats } from '#src/agents/services/agent-heartbeats/agent-heartbeats.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import type { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { HeldTriage } from '#src/questions/services/session-questions/__tests__/support/held-triage.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import { AgentQuestionClosing } from '#src/questions/repositories/agent-question-closing/agent-question-closing.ts';
import { StoredSessionQuestions } from '#src/questions/services/session-questions/stored-session-questions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

type HeartbeatPayload = Parameters<typeof AgentHeartbeatFixtures.message>[0];

const quietMilliseconds = 3 * 60 * 60 * 1000;

/** The studio Mac's session `session-cache` on a real Postgres: its heartbeats, mailbox questions and watchdog, wired as Mission Control wires them. */
export class AskingSessionWorld {
  readonly triage: HeldTriage;
  readonly items: DrizzleNeedsYouItemRepository;
  readonly intake: AgentQuestionIntakeWorld;
  readonly watchdog: PublishingAgentSessionWatchdog;
  private readonly store: AgentQuestionsDatabase;
  private readonly heartbeats: CallerCheckedAgentHeartbeats;
  private nextSeq = 0;

  private constructor(store: AgentQuestionsDatabase) {
    const { database } = store;
    const liveEvents = new InProcessLiveEvents();
    this.store = store;
    this.items = new DrizzleNeedsYouItemRepository({ database });
    this.intake = new AgentQuestionIntakeWorld(store);
    this.triage = new HeldTriage({
      triaging: new RulesNeedsYouTriage({
        repository: this.items,
        liveEvents,
        principals: { find: async () => null },
        questions: StoredSessionQuestions.on({ database, liveEvents }),
      }),
    });
    this.heartbeats = new CallerCheckedAgentHeartbeats({
      repository: new DrizzleAgentHeartbeatRepository({ database }),
      liveEvents,
      triage: this.triage,
      summaries: new RecordedSessionSummaryRequests(),
    });
    this.watchdog = new PublishingAgentSessionWatchdog({
      repository: new DrizzleAgentSessionRepository({ database }),
      liveEvents,
      triage: this.triage,
    });
  }

  /** Reports a heartbeat of the session as the studio Mac, with the next `seq`. */
  async heartbeat(payload: HeartbeatPayload = {}): Promise<void> {
    await this.heartbeats.report({
      caller: {
        principalId: questionIds.studioMac,
        workspaceId: foundingWorkspaceId,
        keyId: 'key',
        scopes: ['heartbeat:write'],
        hue: 'blue',
        account: { kind: 'bench', benchId: 'studio-mac' },
      },
      reporterName: 'seth-laptop',
      message: AgentHeartbeatFixtures.message({
        sessionId: AgentQuestionFixtures.SESSION,
        seq: this.nextSeq++,
        ...payload,
      }),
    });
  }

  /** Asks a mailbox question for the session, or for the subagent `agentId`, and answers its id and the id of the item that asks it. */
  async ask(
    agentId: string | null = null,
  ): Promise<{ questionId: string; itemId: string }> {
    const message = AgentQuestionFixtures.message();
    const payload =
      agentId === null ? message.payload : { ...message.payload, agentId };
    const asked = await this.intake.intake.intake({
      workspaceId: foundingWorkspaceId,
      principalId: questionIds.studioMac,
      message: { ...message, payload },
    });
    if (asked.kind !== 'recorded' || asked.item === null) {
      throw new TypeError('The question did not open an item');
    }
    return { questionId: message.id, itemId: asked.item.id };
  }

  /** Closes the question as its agent reports it answered in the terminal, in a transaction of its own that stays open until `release` when given, and answers the closing. */
  closeFromTerminal(
    questionId: string,
    props: {
      entered?: PromiseWithResolvers<void>;
      release?: Promise<void>;
    } = {},
  ): Promise<AgentQuestionClosingResult> {
    const message = AgentQuestionFixtures.terminalMessage(questionId);
    return this.store.database.system.transaction(async (transaction) => {
      const result = await AgentQuestionClosing.close({
        questions: this.intake.questions,
        links: this.intake.links,
        items: this.items,
        questionItems: this.intake.questionItems,
        principalId: questionIds.studioMac,
        answer: {
          ...message,
          payload: {
            ...message.payload,
            outcome: 'answered',
            answeredIn: 'terminal',
          },
        },
        transaction,
      });
      props.entered?.resolve();
      await props.release;
      return result;
    });
  }

  /** The agent items Needs you lists to Ada, who owns the studio Mac. */
  async listed(): Promise<AgentNeedsYouItem[]> {
    const open = await this.items.listOpen({
      workspaceId: foundingWorkspaceId,
      userId: questionIds.ada,
    });
    return open.filter(
      (item): item is AgentNeedsYouItem =>
        item.kind === 'needs_input' || item.kind === 'stopped_responding',
    );
  }

  /** The stored item, open or resolved, with why it resolved. */
  async stored(id: string) {
    const [row] = await this.store.database.system
      .select()
      .from(needsYouItemTable)
      .where(eq(needsYouItemTable.id, id));
    return row;
  }

  /** The status of the stored question. */
  async statusOf(questionId: string): Promise<string | undefined> {
    return (await this.intake.questions.find(questionId))?.status;
  }

  /** Whether the session's own row is `lost`, as the watchdog leaves it. */
  async sessionIsLost(): Promise<boolean> {
    const [row] = await this.store.database.system
      .select({ liveness: agentSessionTable.liveness })
      .from(agentSessionTable)
      .where(
        and(
          eq(agentSessionTable.sessionId, AgentQuestionFixtures.SESSION),
          eq(agentSessionTable.agentId, NeedsYouItemRows.agentId(null)),
        ),
      );
    return row?.liveness === 'lost';
  }

  /** Opens a session-level item with no mailbox question, as a `question` heartbeat does, and answers its id. */
  async openUnaskedItem(): Promise<string> {
    const item = await this.items.open({
      workspaceId: foundingWorkspaceId,
      reportedBy: questionIds.studioMac,
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: null,
      question: { text: 'Which?' },
      kind: 'needs_input',
    });
    if (item === null) throw new TypeError('The item was not opened');
    return item.id;
  }

  /** Makes the session silent for three hours, so the watchdog finds it lost. */
  async goQuiet(): Promise<void> {
    const at = new Date(Date.now() - quietMilliseconds);
    await this.store.database.system.execute(
      sql`update agent_session set updated_at = ${at} where session_id = ${AgentQuestionFixtures.SESSION}`,
    );
  }

  static async open(
    store: AgentQuestionsDatabase,
  ): Promise<AskingSessionWorld> {
    await store.reset();
    await store.database.system.delete(agentHeartbeatTable);
    return new AskingSessionWorld(store);
  }
}
