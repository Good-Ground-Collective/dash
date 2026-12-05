import { randomUUID } from 'node:crypto';

import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

/** The people and agents in the question tests: Ada owns two benches, and Grace answers. */
export const questionIds = {
  ada: '00000000-0000-4000-8000-0000000000a0',
  grace: '00000000-0000-4000-8000-0000000000a1',
  studioMac: '00000000-0000-4000-8000-0000000000b1',
  otherMac: '00000000-0000-4000-8000-0000000000b2',
} as const;

/** Builds the messages and recording arguments the question tests share. */
export class AgentQuestionFixtures {
  static readonly SESSION = 'session-cache';

  static message(id: string = randomUUID()): AgentQuestion {
    return {
      schemaVersion: '1.0',
      kind: 'agent.question',
      id,
      emittedAt: '2026-12-04T09:30:00Z',
      payload: {
        sessionId: AgentQuestionFixtures.SESSION,
        harness: 'claude-code',
        context: 'I am adding a cache to the widgets.',
        questions: [
          {
            question: 'Which approach should the widget cache use?',
            header: 'Cache',
            multiSelect: false,
            options: [
              { label: 'In memory', description: 'Fast, lost on restart' },
              { label: 'On disk' },
            ],
          },
        ],
        blocking: true,
      },
    };
  }

  /** The arguments to record a new question, with one part replaced where a test needs it. */
  static recording(
    changes: {
      principalId?: string;
      sessionId?: string;
      agentId?: string | null;
      needsYouItemId?: string | null;
      id?: string;
    } = {},
  ) {
    const id = changes.id ?? randomUUID();
    return {
      id,
      principalId: changes.principalId ?? questionIds.studioMac,
      sessionId: changes.sessionId ?? AgentQuestionFixtures.SESSION,
      agentId: changes.agentId ?? null,
      needsYouItemId: changes.needsYouItemId ?? null,
      message: AgentQuestionFixtures.message(id),
    };
  }

  /** An `agent.answer` an agent sends for a question it got answered in the terminal, or withdrew when `outcome` says so, with parts of its payload replaced where a test needs it. */
  static terminalMessage(
    questionId: string,
    changes: Partial<AgentAnswer['payload']> = {},
  ): AgentAnswer {
    return AgentQuestionFixtures.answerMessage(questionId, {
      answeredIn: 'terminal',
      answers: [],
      ...changes,
    });
  }

  /** An `agent.answer` message answered in Dash, with parts of its payload replaced where a test needs it. */
  static answerMessage(
    questionId: string,
    changes: Partial<AgentAnswer['payload']> = {},
  ): AgentAnswer {
    return {
      schemaVersion: '1.0',
      kind: 'agent.answer',
      id: randomUUID(),
      emittedAt: '2026-12-04T09:40:00Z',
      payload: {
        questionId,
        sessionId: AgentQuestionFixtures.SESSION,
        outcome: 'answered',
        answeredIn: 'dash',
        answers: [
          {
            question: 'Which approach should the widget cache use?',
            selected: ['In memory'],
          },
        ],
        ...changes,
      },
    };
  }

  /** The JSON body a person sends to answer `questionId` with one entry choosing `selected`. */
  static answerBody(
    questionId: string,
    selected: string[] = ['In memory'],
  ): string {
    return JSON.stringify({ questionId, answers: [{ selected }] });
  }
}
