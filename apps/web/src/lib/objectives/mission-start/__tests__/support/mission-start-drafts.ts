import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type { ObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import type {
  MissionReadiness,
  MissionReadinessCheck,
  StartedMission,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { ObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import { RecordedObjectiveSync } from '#lib/objectives/mission-start/__tests__/support/recorded-objective-sync.ts';
import { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';

/** A draft for Goodie, whose bench list holds only Mini, for a person whose default is Studio. */
export class Drafts {
  static goodie(
    starts: ObjectiveMissionStarts = new SilentStarts(),
    sync: ObjectiveSync = new RecordedObjectiveSync(),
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
}

/** Mission Control answering each readiness question only when a case says so. */
export class HeldStarts implements ObjectiveMissionStarts {
  readonly questions: PromiseWithResolvers<MissionReadiness>[] = [];

  missionReadiness(): Promise<MissionReadiness> {
    const question = Promise.withResolvers<MissionReadiness>();
    this.questions.push(question);
    return question.promise;
  }

  startMission(): Promise<StartedMission> {
    return Promise.reject(new Error('a mission was started'));
  }

  answer(question: number, status: 'pass' | 'fail'): void {
    this.questions[question]?.resolve({
      ready: status === 'pass',
      checks: [{ id: 'github', status, detail: null }],
    });
  }

  answerTickets(
    question: number,
    status: MissionReadinessCheck['status'],
    helps?: boolean,
  ): void {
    this.questions[question]?.resolve({
      ready: status !== 'fail',
      checks: [{ id: 'breakdown', status, detail: null }],
      preparation: helps === undefined ? undefined : { helps },
    });
  }

  /** Answers with a `host` check, `warn` being a mission marked for a Mac host. */
  answerHost(
    question: number,
    status: 'pass' | 'warn' | 'fail',
    marked = 'acme/app#7',
  ): void {
    this.questions[question]?.resolve({
      ready: status !== 'fail',
      checks: [
        {
          id: 'host',
          status,
          detail:
            status === 'pass' ? null : `Marked for a Mac host: ${marked}.`,
        },
      ],
    });
  }
}

/** A draft with a reviewer, whose first readiness question was answered with a `host` check. */
export class HostDrafts {
  static async answered(status: 'pass' | 'warn' | 'fail') {
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    draft.addLogin('ada');
    const asked = draft.check();
    starts.answerHost(0, status);
    await asked;
    return { draft, starts };
  }

  static async confirmed() {
    const held = await HostDrafts.answered('warn');
    held.draft.confirmHost(true);
    return held;
  }
}

/** A draft whose readiness questions are answered with a ticket row. */
export class TicketDrafts {
  static held(sync: RecordedObjectiveSync = new RecordedObjectiveSync()) {
    const starts = new HeldStarts();
    return { starts, sync, draft: Drafts.goodie(starts, sync) };
  }

  static async answered(
    status: MissionReadinessCheck['status'],
    helps?: boolean,
    sync?: RecordedObjectiveSync,
  ) {
    const held = TicketDrafts.held(sync);
    const asked = held.draft.check();
    held.starts.answerTickets(0, status, helps);
    await asked;
    return held;
  }
}
