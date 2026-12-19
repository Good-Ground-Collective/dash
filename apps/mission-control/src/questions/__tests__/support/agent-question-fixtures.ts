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

  /** The question with links, a recommended option and a preview on the second option, which `asks` carries whole. */
  static fullyAskedMessage(): AgentQuestion {
    const message = AgentQuestionFixtures.message();
    message.payload.links = { repository: 'acme/widgets', branch: 'cache' };
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.recommended = 'In memory';
    first.options[1] = { label: 'On disk', preview: 'const cache = disk();' };
    return message;
  }

  /** The 1.3 question with every field 1.3 added: the epic and initiative links, a reserved `to`, and `keepDecision` on the question. */
  static messageWithLinksAndKeepDecision(): AgentQuestion {
    const message = AgentQuestionFixtures.message();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.keepDecision = true;
    return {
      ...message,
      schemaVersion: '1.3',
      payload: {
        ...message.payload,
        to: 'owner',
        links: { epic: 'acme/widgets#978', initiative: 'acme/widgets#900' },
      },
    };
  }

  /** A routed `AskUserQuestion` of a session running a mission: two parts, none marked `keepDecision`, a `toolUseId`, and the mission's epic unless `links` says otherwise. */
  static routedAskMessage(
    changes: { links?: AgentQuestion['payload']['links'] } = {},
  ): AgentQuestion {
    const message = AgentQuestionFixtures.message();
    return {
      ...message,
      schemaVersion: '1.3',
      payload: {
        ...message.payload,
        toolUseId: 'toolu_01ABC123',
        links:
          'links' in changes ? changes.links : { epic: 'acme/widgets#978' },
        questions: [
          ...message.payload.questions,
          {
            question: 'Where should the cache live?',
            header: 'Location',
            multiSelect: false,
            options: [{ label: 'Next to the widget' }, { label: 'Shared' }],
          },
        ],
      },
    };
  }

  /** The owner's choices for both parts of `routedAskMessage`: a label for the first and free text for the second. */
  static routedAskAnswers(): AgentAnswer['payload']['answers'] {
    return [
      {
        question: 'Which approach should the widget cache use?',
        selected: ['On disk'],
      },
      {
        question: 'Where should the cache live?',
        selected: [],
        other: 'Behind the API',
      },
    ];
  }

  /** The question as the subagent `agentId` asks it. */
  static subagentMessage(agentId: string): AgentQuestion {
    const message = AgentQuestionFixtures.message();
    return { ...message, payload: { ...message.payload, agentId } };
  }

  /** A permission ask emitted `emittedMinutesAgo` minutes ago that expires `lifetimeMinutes` after it was emitted. By default it is fresh and open for 15 minutes. */
  static permissionMessage(
    changes: {
      id?: string;
      emittedMinutesAgo?: number;
      lifetimeMinutes?: number;
      options?: { label: string }[];
      command?: string;
    } = {},
  ): AgentQuestion {
    const emitted = Date.now() - (changes.emittedMinutesAgo ?? 0) * 60_000;
    const expires = emitted + (changes.lifetimeMinutes ?? 15) * 60_000;
    const message = AgentQuestionFixtures.message(changes.id);
    return {
      ...message,
      schemaVersion: '1.2',
      emittedAt: new Date(emitted).toISOString(),
      payload: {
        ...message.payload,
        context: 'The agent wants to run a command.',
        questions: [
          {
            question: 'Allow Bash to run this command?',
            header: 'Permission',
            multiSelect: false,
            options: changes.options ?? [
              { label: 'Allow once' },
              { label: 'Deny' },
            ],
          },
        ],
        permission: {
          tool: 'Bash',
          command: changes.command ?? 'pnpm test\n  --filter web',
          cwd: '/work/dash',
          reason: 'Not on the allow list.',
          expiresAt: new Date(expires).toISOString(),
        },
      },
    };
  }

  /** The JSON body a person sends to decide a permission ask. */
  static decisionBody(
    questionId: string,
    decision: { behavior: 'allow' | 'deny'; note?: string },
  ): string {
    return JSON.stringify({ questionId, decision });
  }

  /** An answer body that picks "Allow once" and carries no `decision`. */
  static decisionlessBody(questionId: string): string {
    return JSON.stringify({
      questionId,
      answers: [{ selected: ['Allow once'] }],
    });
  }

  /** The arguments to record a new question, with one part replaced where a test needs it. */
  static recording(
    changes: {
      principalId?: string;
      sessionId?: string;
      agentId?: string | null;
      needsYouItemId?: string | null;
      id?: string;
      permission?: boolean;
    } = {},
  ) {
    const id = changes.id ?? randomUUID();
    return {
      id,
      principalId: changes.principalId ?? questionIds.studioMac,
      sessionId: changes.sessionId ?? AgentQuestionFixtures.SESSION,
      agentId: changes.agentId ?? null,
      needsYouItemId: changes.needsYouItemId ?? null,
      message:
        changes.permission === true
          ? AgentQuestionFixtures.permissionMessage({ id })
          : AgentQuestionFixtures.message(id),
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
