import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';

import { PermissionAnswerMapper } from '#src/services/permission-router/decision/permission-answer-mapper.js';

type Payload = AgentAnswer['payload'];

class Answers {
  static with(overrides: Partial<Payload>): Payload {
    return {
      questionId: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56',
      sessionId: 's',
      outcome: 'answered',
      answeredIn: 'dash',
      answers: [],
      ...overrides,
    };
  }
}

describe('PermissionAnswerMapper decision', () => {
  it('prints exactly the allow shape Claude Code reads, with no updatedPermissions', () => {
    const output = PermissionAnswerMapper.output(
      Answers.with({ decision: { behavior: 'allow' } }),
    );

    expect(JSON.stringify(output)).toBe(
      '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}',
    );
  });

  it('prints a deny with its note as the message', () => {
    expect(
      PermissionAnswerMapper.output(
        Answers.with({ decision: { behavior: 'deny', note: 'No' } }),
      )?.hookSpecificOutput.decision,
    ).toEqual({ behavior: 'deny', message: 'No' });
  });

  it('prints a deny with a default message when there is no note', () => {
    expect(
      PermissionAnswerMapper.output(
        Answers.with({ decision: { behavior: 'deny' } }),
      )?.hookSpecificOutput.decision,
    ).toEqual({ behavior: 'deny', message: 'Denied from Dash.' });
  });

  it('reads decision over the selected option when both are present', () => {
    expect(
      PermissionAnswerMapper.output(
        Answers.with({
          decision: { behavior: 'allow' },
          answers: [{ question: 'q', selected: ['Deny'] }],
        }),
      )?.hookSpecificOutput.decision,
    ).toEqual({ behavior: 'allow' });
  });
});

describe('PermissionAnswerMapper with an older relay that stripped decision', () => {
  it('allows when only "Allow once" is selected', () => {
    expect(
      PermissionAnswerMapper.output(
        Answers.with({
          answers: [{ question: 'q', selected: ['Allow once'] }],
        }),
      )?.hookSpecificOutput.decision,
    ).toEqual({ behavior: 'allow' });
  });

  it('denies with the other text as the note', () => {
    expect(
      PermissionAnswerMapper.output(
        Answers.with({
          answers: [
            { question: 'q', selected: ['Deny'], other: 'Not on prod' },
          ],
        }),
      )?.hookSpecificOutput.decision,
    ).toEqual({ behavior: 'deny', message: 'Not on prod' });
  });

  it('denies with the default message when the deny has no note', () => {
    expect(
      PermissionAnswerMapper.output(
        Answers.with({ answers: [{ question: 'q', selected: ['Deny'] }] }),
      )?.hookSpecificOutput.decision,
    ).toEqual({ behavior: 'deny', message: 'Denied from Dash.' });
  });

  it.each([
    ['a note with no option', [{ question: 'q', selected: [], other: 'ok' }]],
    ['both options', [{ question: 'q', selected: ['Allow once', 'Deny'] }]],
    ['an unknown label', [{ question: 'q', selected: ['Always allow'] }]],
    [
      'allow with a note',
      [{ question: 'q', selected: ['Allow once'], other: 'sure' }],
    ],
    [
      'two entries',
      [
        { question: 'q', selected: ['Allow once'] },
        { question: 'r', selected: ['Allow once'] },
      ],
    ],
    ['no entries', []],
  ])('allows nothing for %s', (_name, answers) => {
    expect(
      PermissionAnswerMapper.output(Answers.with({ answers })),
    ).toBeUndefined();
  });
});
