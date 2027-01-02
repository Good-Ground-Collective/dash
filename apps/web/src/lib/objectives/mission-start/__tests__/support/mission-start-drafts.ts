import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type { ObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import type {
  MissionReadiness,
  PreparationChat,
  StartedMission,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { ObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import { HeldStarts } from '#lib/objectives/mission-start/__tests__/support/held-starts.ts';
import { RecordedObjectiveSync } from '#lib/objectives/mission-start/__tests__/support/recorded-objective-sync.ts';
import { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';

/** A draft for Goodie, whose bench list holds only Mini, for a person whose default is Studio. */
export class MissionStartDrafts {
  /** Goodie's draft, with Mission Control holding its answers. */
  static held() {
    const starts = new HeldStarts();
    return { starts, draft: MissionStartDrafts.goodie(starts) };
  }

  static goodie(
    starts: ObjectiveMissionStarts = new SilentStarts(),
    sync: ObjectiveSync = new RecordedObjectiveSync({}),
  ): MissionStartDraftSvelte {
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
      connectionId: 'github-orchard',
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
      repositories: [{ fullName: 'orchard/app', defaultBranch: 'trunk' }],
    };
    return new MissionStartDraftSvelte({ offer, starts, sync });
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

  prepare(): Promise<PreparationChat> {
    return Promise.reject(new Error('a preparation chat was started'));
  }
}
