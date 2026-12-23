import { describe, expect, it } from 'vitest';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { AgentProfileView } from '#lib/agent-profiles/agent-profile-view.ts';

const profile: AgentProfile = {
  id: 'night',
  name: 'Night shift',
  persona: '',
  personaEnabled: true,
  plugins: ['notes@local'],
  benches: [{ benchId: 'attic', benchName: 'Attic', isDefault: true }],
  githubApp: null,
  archivedAt: null,
};

describe('AgentProfileView', () => {
  it('lists each reported plugin once, along with selected ones no bench reports', () => {
    expect(
      AgentProfileView.pluginChoices({
        profile,
        reported: ['flight-rules@flight-rules', 'flight-rules@flight-rules'],
      }),
    ).toEqual([
      { id: 'flight-rules@flight-rules', selected: false },
      { id: 'notes@local', selected: true },
    ]);
  });

  it('lists the owner’s benches by name with where the agent stands on each', () => {
    expect(
      AgentProfileView.benchChoices({
        profile,
        benches: [
          { id: 'studio', name: 'Studio' },
          { id: 'attic', name: 'Attic' },
        ],
      }),
    ).toEqual([
      { id: 'attic', name: 'Attic', assigned: true, isDefault: true },
      { id: 'studio', name: 'Studio', assigned: false, isDefault: false },
    ]);
  });
});
