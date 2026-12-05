import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionIntakeResult } from '#src/questions/contracts/agent-question-intake-result.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** Stores a question and ties it to the Needs you item that asks the person. */
export class AgentQuestionLinking {
  /** Stores the question, and when it is new links it to the open `needs_input` item of its session or subagent, opening one when there is none. When a lost-session (`stopped_responding`) item holds the session's slot, the question proves the session is alive, so that item is resolved as `resumed` and the `needs_input` item is opened in its place, in the same transaction, and the resolved item is answered in `resolved`. A session whose own row or the subagent's own row has ended can't take an item and leaves the question stored and unlinked. Runs on `transaction` when given. */
  static async link(props: {
    questions: AgentQuestionRepository;
    items: NeedsYouItemRepository;
    questionItems: NeedsYouItemQuestions;
    principalId: string;
    message: AgentQuestion;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentQuestionIntakeResult> {
    const {
      questions,
      items,
      questionItems,
      principalId,
      message,
      transaction,
    } = props;
    const { sessionId } = message.payload;
    const agentId = message.payload.agentId ?? null;
    const session = {
      reportedBy: principalId,
      sessionId,
      agentId,
      transaction,
    };

    const parentEnded = await items.lockParent(session);

    const recorded = await questions.record({
      id: message.id,
      principalId,
      sessionId,
      agentId,
      needsYouItemId: null,
      message,
      transaction,
    });
    if (recorded.kind !== 'recorded') {
      return recorded;
    }
    const { item, resolved } = parentEnded
      ? { item: null, resolved: [] }
      : await AgentQuestionLinking.openItem({
          items,
          questionItems,
          session,
          message,
        });
    if (item !== null) {
      await questions.linkNeedsYouItem({
        id: message.id,
        needsYouItemId: item.id,
        transaction,
      });
    }
    const question =
      item === null
        ? recorded.question
        : { ...recorded.question, needsYouItemId: item.id };
    return { kind: 'recorded', question, item, resolved };
  }

  private static async openItem(props: {
    items: NeedsYouItemRepository;
    questionItems: NeedsYouItemQuestions;
    session: {
      reportedBy: string;
      sessionId: string;
      agentId: string | null;
      transaction: DatabaseExecutor | undefined;
    };
    message: AgentQuestion;
  }): Promise<{
    item: AgentNeedsYouItem | null;
    resolved: AgentNeedsYouItem[];
  }> {
    const { items, questionItems, session } = props;
    const open = await questionItems.findOpen(session);
    if (open !== null) {
      return { item: open, resolved: [] };
    }

    const headline = AgentQuestionLinking.headline(props.message);
    const opened = await items.open({
      ...session,
      question: headline,
      kind: 'needs_input',
    });
    if (opened !== null) {
      return { item: opened, resolved: [] };
    }

    const found = await questionItems.findOpen(session);
    if (found !== null || session.agentId !== null) {
      return { item: found, resolved: [] };
    }

    return AgentQuestionLinking.replaceStopped({
      items,
      questionItems,
      session,
      headline,
    });
  }

  /** Resolves the session's `stopped_responding` item as `resumed` and opens the `needs_input` item in its place. When nothing was resolved, another intake for the session got there first, so the item it opened is the one to link, and nothing is reported as resolved so the owner is pushed once. */
  private static async replaceStopped(props: {
    items: NeedsYouItemRepository;
    questionItems: NeedsYouItemQuestions;
    session: {
      reportedBy: string;
      sessionId: string;
      agentId: string | null;
      transaction: DatabaseExecutor | undefined;
    };
    headline: AgentHeartbeatQuestion;
  }): Promise<{
    item: AgentNeedsYouItem | null;
    resolved: AgentNeedsYouItem[];
  }> {
    const { items, questionItems, session, headline } = props;
    const resolved = await items.resolveStopped({
      reportedBy: session.reportedBy,
      sessionId: session.sessionId,
      reason: 'resumed',
      transaction: session.transaction,
    });
    if (resolved.length === 0) {
      return { item: await questionItems.findOpen(session), resolved };
    }
    const replacement = await items.open({
      ...session,
      question: headline,
      kind: 'needs_input',
    });
    return { item: replacement, resolved };
  }

  /** The first question in the shape a heartbeat reports, so pushes and older pages that read `question` have words to show. */
  private static headline(message: AgentQuestion): AgentHeartbeatQuestion {
    const [first] = message.payload.questions;
    return {
      text: first?.question ?? message.payload.context,
      options: first?.options.map(({ label, description }) =>
        description === undefined ? { label } : { label, description },
      ),
    };
  }
}
