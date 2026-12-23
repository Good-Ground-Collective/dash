import { describe, expect, it } from 'vitest';
import type { AssignedBench } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { AgentProfileBenchEdits } from '#lib/agent-profiles/agent-profile-bench-edits.ts';

const studio: AssignedBench = {
  benchId: 'studio',
  benchName: 'Studio',
  isDefault: true,
};
const attic: AssignedBench = {
  benchId: 'attic',
  benchName: 'Attic',
  isDefault: false,
};

describe('AgentProfileBenchEdits', () => {
  it('makes the first bench assigned the default', () => {
    expect(
      AgentProfileBenchEdits.assign({
        current: [],
        benchId: 'attic',
        assigned: true,
      }),
    ).toEqual({ benches: [{ benchId: 'attic' }], defaultBenchId: 'attic' });
  });

  it('keeps the default when another bench joins', () => {
    expect(
      AgentProfileBenchEdits.assign({
        current: [studio],
        benchId: 'attic',
        assigned: true,
      }).defaultBenchId,
    ).toBe('studio');
  });

  it('passes the default on when the default bench is removed', () => {
    expect(
      AgentProfileBenchEdits.assign({
        current: [studio, attic],
        benchId: 'studio',
        assigned: false,
      }),
    ).toEqual({ benches: [{ benchId: 'attic' }], defaultBenchId: 'attic' });
  });

  it('has no default once no bench is left', () => {
    expect(
      AgentProfileBenchEdits.assign({
        current: [studio],
        benchId: 'studio',
        assigned: false,
      }),
    ).toEqual({ benches: [], defaultBenchId: null });
  });

  it('moves the default without changing the benches', () => {
    expect(
      AgentProfileBenchEdits.makeDefault({
        current: [studio, attic],
        benchId: 'attic',
      }),
    ).toEqual({
      benches: [{ benchId: 'studio' }, { benchId: 'attic' }],
      defaultBenchId: 'attic',
    });
  });
});
