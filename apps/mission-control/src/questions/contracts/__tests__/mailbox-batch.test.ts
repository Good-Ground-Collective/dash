import { describe, expect, it } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  agentArtifact,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';
import {
  maxMailboxEnvelopeBytes,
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

describe('maxMailboxEnvelopeBytes', () => {
  it('is the larger schema bound rounded up to the next 64 KiB', () => {
    const bound = Math.max(
      JsonSizeBound.maxBytes(agentQuestion.schema),
      JsonSizeBound.maxBytes(agentArtifact.schema),
    );

    expect(maxMailboxEnvelopeBytes % (64 * 1024)).toBe(0);
    expect(maxMailboxEnvelopeBytes).toBeGreaterThanOrEqual(bound);
    expect(maxMailboxEnvelopeBytes - bound).toBeLessThan(64 * 1024);
  });
});
