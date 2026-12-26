import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { WorkspacePersonLiveEvent } from '#src/live/contracts/live-event.ts';
import type { AgentQuestionAnsweredIn } from '#src/questions/definitions/agent-question-answered-in/agent-question-answered-in.ts';
import type { AgentQuestionOutcome } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';

/** The `question.closed` event as its publishers may send it, so a publisher typed with it can send nothing else. */
export interface QuestionClosedLiveEvent extends WorkspacePersonLiveEvent {
  type: 'question.closed';
  audience: { kind: 'person'; userId: string; workspaceId: string };
}

/** Tells the card which state closed it: answered in Dash or the terminal, withdrawn (`reason` says whether "I'm away" was switched off), or cancelled when the session ended. */
export class QuestionClosedEvent {
  /** The `question.closed` event for one person. The audience names the question's workspace, which the event's data never carries. `answers` are the winning answers and belong only to a question answered in Dash. */
  static of(props: {
    userId: string;
    workspaceId: string;
    questionId: string;
    sessionId: string;
    needsYouItemId: string | null;
    outcome: AgentQuestionOutcome;
    answeredIn: AgentQuestionAnsweredIn | null;
    reason: 'away-off' | 'agent' | null;
    answers?: AgentAnswer['payload']['answers'] | undefined;
  }): QuestionClosedLiveEvent {
    const { userId, workspaceId, answers, ...closed } = props;
    return {
      type: 'question.closed',
      audience: { kind: 'person', userId, workspaceId },
      data: z
        .json()
        .parse(answers === undefined ? closed : { ...closed, answers }),
    };
  }
}
