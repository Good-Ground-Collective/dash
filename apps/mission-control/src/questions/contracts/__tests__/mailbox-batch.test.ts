import { describe, expect, it } from 'vitest';

import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  mailboxBatchSchema,
  mailboxQuestionSchema,
} from '#src/questions/contracts/mailbox-batch.ts';

const permission = AgentQuestionFixtures.permissionMessage;

describe('mailboxQuestionSchema taking a permission ask', () => {
  it.each([
    ['a fresh ask', {}],
    [
      'an ask that expires exactly 16 minutes after it was emitted',
      { lifetimeMinutes: 16 },
    ],
    [
      'options in the other order',
      { options: [{ label: 'Deny' }, { label: 'Allow once' }] },
    ],
    ['a command of 8000 characters', { command: 'c'.repeat(8000) }],
  ])('takes %s', (_, changes) => {
    expect(mailboxQuestionSchema.safeParse(permission(changes)).success).toBe(
      true,
    );
  });

  it('keeps a multi-line command verbatim', () => {
    const command = 'pnpm test\n  --filter web\n';

    const parsed = mailboxQuestionSchema.parse(permission({ command }));

    expect(parsed.payload.permission?.command).toBe(command);
  });
});

describe('mailboxQuestionSchema refusing a permission ask', () => {
  it.each([
    [
      'expires over 16 minutes after it was emitted',
      { lifetimeMinutes: 17 },
      'payload.permission.expiresAt',
    ],
    [
      'expires before it was emitted',
      { lifetimeMinutes: -1 },
      'payload.permission.expiresAt',
    ],
    [
      'expires the moment it was emitted',
      { lifetimeMinutes: 0 },
      'payload.permission.expiresAt',
    ],
    [
      'offers only one option',
      { options: [{ label: 'Allow once' }] },
      'payload.questions.0.options',
    ],
    [
      'offers a third option',
      {
        options: [
          { label: 'Allow once' },
          { label: 'Deny' },
          { label: 'Always allow' },
        ],
      },
      'payload.questions',
    ],
    [
      'offers other labels',
      { options: [{ label: 'Yes' }, { label: 'No' }] },
      'payload.questions',
    ],
    [
      'repeats one option',
      { options: [{ label: 'Deny' }, { label: 'Deny' }] },
      'payload.questions',
    ],
    [
      'has a command of 8001 characters',
      { command: 'c'.repeat(8001) },
      'payload.permission.command',
    ],
  ])('refuses an ask that %s', (_, changes, path) => {
    const result = mailboxQuestionSchema.safeParse(permission(changes));

    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(
      path,
    );
  });
});

describe('mailboxQuestionSchema refusing a permission ask with the wrong questions', () => {
  it('refuses an ask with more than one question', () => {
    const ask = permission();
    const [only] = ask.payload.questions;

    const result = mailboxQuestionSchema.safeParse({
      ...ask,
      payload: {
        ...ask.payload,
        questions: [only, { ...only, question: 'Another question?' }],
      },
    });

    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'payload.questions',
    ]);
  });

  it('takes a plain question whatever its options are', () => {
    const plain = AgentQuestionFixtures.message();

    expect(mailboxQuestionSchema.safeParse(plain).success).toBe(true);
  });
});

const unlistedArtifact = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

class SharedRuleIssues {
  static of(
    message: ReturnType<typeof AgentQuestionFixtures.message>,
  ): { path: string; message: string }[] {
    const result = mailboxQuestionSchema.safeParse(message);

    return (
      result.error?.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })) ?? []
    );
  }
}

describe('mailboxQuestionSchema refusing the rules across a question', () => {
  it('refuses a recommended label that is not an option, naming the question', () => {
    const message = AgentQuestionFixtures.message();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.recommended = 'Somewhere else';

    expect(SharedRuleIssues.of(message)).toEqual([
      {
        path: 'payload.questions.0.recommended',
        message:
          'Question 1: the recommended answer “Somewhere else” is not one of its options.',
      },
    ]);
  });

  it('refuses an artifact listed twice', () => {
    const message = AgentQuestionFixtures.message();
    message.payload.artifacts = [
      { artifactId: unlistedArtifact },
      { artifactId: unlistedArtifact },
    ];

    expect(SharedRuleIssues.of(message)).toEqual([
      {
        path: 'payload.artifacts.1.artifactId',
        message: `Artifact ${unlistedArtifact} is listed more than once.`,
      },
    ]);
  });

  it('refuses an option variant that names an artifact not listed', () => {
    const message = AgentQuestionFixtures.message();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.options[0] = {
      label: 'In memory',
      variant: { artifactId: unlistedArtifact, key: 'memory' },
    };

    expect(SharedRuleIssues.of(message)).toEqual([
      {
        path: 'payload.questions.0.options.0.variant.artifactId',
        message: `Question 1: the variant of option “In memory” names artifact ${unlistedArtifact}, which is not listed in \`artifacts\`.`,
      },
    ]);
  });
});

describe('mailboxQuestionSchema taking and refusing actions', () => {
  const action = { label: 'Open thread', url: 'https://github.com/o/r/pull/1' };

  it('takes an action and keeps it', () => {
    const message = AgentQuestionFixtures.message();
    message.payload.actions = [action];

    const parsed = mailboxQuestionSchema.parse(message);

    expect(parsed.payload.actions).toEqual([action]);
  });

  it.each([
    ['an http URL', [{ ...action, url: 'http://example.com' }]],
    ['five entries', [action, action, action, action, action]],
  ])('refuses %s', (_, actions) => {
    const message = AgentQuestionFixtures.message();
    message.payload.actions = actions;

    expect(mailboxQuestionSchema.safeParse(message).success).toBe(false);
  });
});

describe('mailboxQuestionSchema still taking what it always took', () => {
  it('takes repeated question texts, repeated labels and an option called "Other"', () => {
    const message = AgentQuestionFixtures.message();
    const [first] = message.payload.questions;
    if (first === undefined) throw new Error('The fixture asks a question');
    first.options = [{ label: 'Other' }, { label: 'Other' }];
    message.payload.questions = [first, { ...first }];

    expect(mailboxQuestionSchema.safeParse(message).success).toBe(true);
  });
});

describe('mailboxBatchSchema sorting mission notes', () => {
  it('sorts the four kinds of note into note items', () => {
    const notes = [
      MissionNoteFixtures.decision(),
      MissionNoteFixtures.problem(),
      MissionNoteFixtures.observation(),
      MissionNoteFixtures.handoff(),
    ];

    const { messages } = mailboxBatchSchema.parse({ messages: notes });

    expect(
      messages.map((item) => item.valid && [item.kind, item.message.kind]),
    ).toEqual([
      ['note', 'mission.decision'],
      ['note', 'mission.problem'],
      ['note', 'mission.observation'],
      ['note', 'mission.handoff'],
    ]);
  });

  it('reports a note without its required text as malformed', () => {
    const note = MissionNoteFixtures.handoff();
    const { next: _next, ...payload } = note.payload;

    const { messages } = mailboxBatchSchema.parse({
      messages: [{ ...note, payload }],
    });

    expect(messages).toMatchObject([
      {
        valid: false,
        reason: 'malformed',
        issues: [{ path: 'payload.next' }],
      },
    ]);
  });
});
