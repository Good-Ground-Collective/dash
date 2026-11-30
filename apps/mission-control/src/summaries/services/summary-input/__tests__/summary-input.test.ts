import { describe, expect, it } from 'vitest';

import { summaryLimits } from '#src/summaries/definitions/summary-limits/summary-limits.ts';
import { SummaryInput } from '#src/summaries/services/summary-input/summary-input.ts';

describe('SummaryInput', () => {
  it('keeps prose as it is', () => {
    expect(SummaryInput.of('Fixed the sync race.\n\nTests pass.')).toBe(
      'Fixed the sync race.\n\nTests pass.',
    );
  });

  it.each([
    ['a backtick fence', 'Before.\n```ts\nconst x = 1;\n```\nAfter.'],
    ['a tilde fence', 'Before.\n~~~\nconst x = 1;\n~~~\nAfter.'],
    ['a longer fence', 'Before.\n````\nconst x = 1;\n```\n````\nAfter.'],
    [
      'a fence with an info string',
      'Before.\n```bash x\nconst x = 1;\n```\nAfter.',
    ],
    ['a fence opened mid-line', 'Before. ```const x = 1;```\nAfter.'],
  ])('takes out %s', (_label, message) => {
    const input = SummaryInput.of(message);

    expect(input).not.toContain('const x');
    expect(input).toContain('Before.');
    expect(input).toContain('After.');
  });

  it('drops everything from a fence that is never closed', () => {
    expect(SummaryInput.of('Kept.\n```\nconst secret = 1;\nmore')).toBe(
      'Kept.',
    );
  });

  it('answers null when nothing but code was left', () => {
    expect(SummaryInput.of('```\nonly code\n```')).toBeNull();
    expect(SummaryInput.of('   \n')).toBeNull();
  });

  it('cuts the message to the longest input without splitting a character', () => {
    const input = SummaryInput.of(
      '🙂'.repeat(summaryLimits.maxInputCharacters + 50),
    );

    expect(Array.from(input ?? '')).toHaveLength(
      summaryLimits.maxInputCharacters,
    );
  });
});
