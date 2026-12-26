import { randomUUID } from 'node:crypto';

import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import { noteIds } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

type Links = NonNullable<AgentQuestion['payload']['links']>;

/** The question and answers a decision is made from, for one part that asks which cache to use. */
export class QuestionDecisionFixtures {
  static readonly CACHE_QUESTION =
    'Which approach should the widget cache use?';

  /** A question with one part marked `keepDecision` and the epic and initiative links, with `links` replacing them when given. */
  static question(links?: Links): AgentQuestion {
    return {
      schemaVersion: '1.3',
      kind: 'agent.question',
      id: randomUUID(),
      emittedAt: '2026-12-04T09:30:00Z',
      payload: {
        sessionId: 'session-cache',
        harness: 'claude-code',
        context: 'I am adding a cache to the widgets.',
        links: links ?? {
          epic: 'acme/widgets#978',
          initiative: 'acme/widgets#900',
          ticket: 'acme/widgets#12',
        },
        questions: [
          {
            question: QuestionDecisionFixtures.CACHE_QUESTION,
            header: 'Cache',
            multiSelect: true,
            keepDecision: true,
            options: [{ label: 'In memory' }, { label: 'On disk' }],
          },
        ],
        blocking: true,
      },
    };
  }

  /** The question with a second part that is not marked `keepDecision`. */
  static withUnkeptPart(message: AgentQuestion): AgentQuestion {
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    return {
      ...message,
      payload: {
        ...message.payload,
        questions: [
          first,
          { ...first, question: 'Which format?', keepDecision: false },
        ],
      },
    };
  }

  /** The answers to the cache question, one entry choosing `selected`, with the free text `other` when given. */
  static answers(
    selected: string[],
    other?: string,
  ): AgentAnswer['payload']['answers'] {
    const answer: AgentAnswer['payload']['answers'][number] = {
      question: QuestionDecisionFixtures.CACHE_QUESTION,
      selected,
    };
    if (other !== undefined) {
      answer.other = other;
    }
    return [answer];
  }

  /** The owner and the question the decisions are made for. */
  static request(
    message: AgentQuestion,
    answers: AgentAnswer['payload']['answers'],
  ) {
    return {
      questionId: message.id,
      message,
      answers,
      workspaceId: foundingWorkspaceId,
      ownerUserId: noteIds.ada,
      answeredIn: 'dash',
    } as const;
  }
}
