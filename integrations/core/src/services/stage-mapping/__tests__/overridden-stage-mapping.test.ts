import { describe, expect, it } from 'vitest';

import { DefaultStageMapping } from '#src/services/stage-mapping/default-stage-mapping.ts';
import { OverriddenStageMapping } from '#src/services/stage-mapping/overridden-stage-mapping.ts';

const mapping = new OverriddenStageMapping({
  overrides: new Map([
    ['Ready for Refinement', 'review'],
    ['Awaiting Sign-off', 'done'],
  ]),
  fallback: new DefaultStageMapping(),
});

describe('OverriddenStageMapping', () => {
  it('gives a status the stage chosen for its name, whatever its category', () => {
    expect(
      mapping.stageOf({ name: 'Ready for Refinement', category: 'new' }),
    ).toBe('review');
    expect(mapping.stageOf({ name: 'Awaiting Sign-off', category: null })).toBe(
      'done',
    );
  });

  it('leaves every other status to the fallback', () => {
    expect(mapping.stageOf({ name: 'In Progress', category: null })).toBe(
      'doing',
    );
    expect(mapping.stageOf({ name: 'Backlog', category: 'new' })).toBe('todo');
  });
});
