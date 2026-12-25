import { describe, expect, it } from 'vitest';
import type { ObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import type {
  MissionReadiness,
  StartedMission,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';
import { MissionStartWording } from '#lib/objectives/mission-start/mission-start-wording.ts';

/** A draft for Goodie, whose bench list holds only Mini, for a person whose default is Studio. */
class Drafts {
  static goodie(): MissionStartDraftSvelte {
    const goodie: AgentProfile = {
      id: 'goodie',
      name: 'Goodie',
      persona: '',
      personaEnabled: false,
      plugins: [],
      benches: [{ benchId: 'mini', benchName: 'Mini', isDefault: true }],
      githubApp: null,
      archivedAt: null,
    };
    const offer: MissionStartOffer = {
      objectiveId: 'E_1',
      kind: 'epic',
      title: 'Sync queue',
      initiativeTitle: null,
      trackerUrl: 'https://github.com/orchard/sync/issues/41',
      provider: 'github',
      agents: [goodie],
      tokens: null,
      benches: { defaultBenchId: 'studio', benches: [] },
      login: null,
      baseBranch: 'main',
    };
    return new MissionStartDraftSvelte({ offer, starts: new SilentStarts() });
  }
}

/** Mission Control that these cases never reach. */
class SilentStarts implements ObjectiveMissionStarts {
  missionReadiness(): Promise<MissionReadiness> {
    return Promise.reject(new Error('readiness was asked'));
  }

  startMission(): Promise<StartedMission> {
    return Promise.reject(new Error('a mission was started'));
  }
}

describe('MissionStartDraftSvelte.benchUnassigned', () => {
  it('reads a bench outside the agent’s list as unassigned', () => {
    const draft = Drafts.goodie();

    draft.pickBench('studio');

    expect(draft.benchUnassigned).toBe(true);
  });

  it('reads the agent’s own default bench as assigned', () => {
    const draft = Drafts.goodie();

    draft.pickBench('');

    expect(draft.benchUnassigned).toBe(false);
  });
});

describe('MissionStartWording.fix', () => {
  it.each([
    { benchUnassigned: true, href: '/settings/agents/goodie' },
    { benchUnassigned: false, href: '/settings/tasks' },
  ])(
    'sends a failing bench check with unassigned $benchUnassigned to $href',
    ({ benchUnassigned, href }) => {
      const fix = MissionStartWording.fix({
        check: 'bench',
        agentId: 'goodie',
        trackerUrl: 'https://github.com/orchard/sync/issues/41',
        provider: 'github',
        benchUnassigned,
      });

      expect(fix.href).toBe(href);
    },
  );
});
