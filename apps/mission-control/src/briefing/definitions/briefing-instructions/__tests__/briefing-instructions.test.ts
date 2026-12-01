import { describe, expect, it } from 'vitest';

import { briefingInstructions } from '#src/briefing/definitions/briefing-instructions/briefing-instructions.ts';

describe('briefing instructions on repeats', () => {
  it('tell the model never to repeat a sentence', () => {
    expect(briefingInstructions).toContain('Never repeat a sentence');
  });
});
