import { describe, expect, it } from 'vitest';

import { briefingInstructions } from '#src/briefing/definitions/briefing-instructions/briefing-instructions.ts';

describe('briefing instructions on repeats', () => {
  it('tell the model never to repeat a sentence', () => {
    expect(briefingInstructions).toContain('Never repeat a sentence');
  });
});

describe('briefing instructions on the closing', () => {
  it.each([
    'optional closing',
    'leave the closing empty',
    'Never write a sentence saying the pace is too thin',
    'not enough movement or data to forecast',
  ])('say %s', (phrase) => {
    expect(briefingInstructions).toContain(phrase);
  });
});

describe('briefing instructions on the snapshot', () => {
  it.each([
    'data',
    'Never state or invent a due date',
    'Work continues on X, Y and Z',
    'only items that are in the snapshot',
    'only when a source is stale or erroring',
    'the `stale` and `lastError` fields',
  ])('say %s', (phrase) => {
    expect(briefingInstructions).toContain(phrase);
  });
});
