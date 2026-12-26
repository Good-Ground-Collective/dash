import { describe, expect, it } from 'vitest';
import { StudioDecision } from '#lib/artifacts/studio/dialog/studio-decision.ts';

const review = {
  question: 'Is the plan ready?',
  header: 'Review',
  multiSelect: false,
  options: [
    { label: 'Approve', description: 'Start the work.' },
    { label: 'Request changes' },
  ],
  recommended: 'Approve',
};

describe('StudioDecision', () => {
  it('takes one single-choice question', () => {
    expect(StudioDecision.takes({ questions: [review] })).toBe(true);
  });

  it('leaves several questions, several picks and permissions to the answer bar', () => {
    const permission = {
      tool: 'Bash',
      command: 'pnpm test',
      cwd: '/work/dash',
      expiresAt: new Date('2026-12-06T09:00:00Z'),
    };

    expect(StudioDecision.takes({ questions: [review, review] })).toBe(false);
    expect(
      StudioDecision.takes({
        questions: [{ ...review, multiSelect: true }],
      }),
    ).toBe(false);
    expect(
      StudioDecision.takes({
        questions: [review],
        permission,
      }),
    ).toBe(false);
  });

  it('lists the options in order with the recommended one marked', () => {
    expect(StudioDecision.options({ questions: [review] })).toEqual([
      {
        position: 0,
        label: 'Approve',
        description: 'Start the work.',
        recommended: true,
      },
      {
        position: 1,
        label: 'Request changes',
        description: null,
        recommended: false,
      },
    ]);
  });
});
