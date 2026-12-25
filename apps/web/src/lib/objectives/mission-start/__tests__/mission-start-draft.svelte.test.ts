import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ObjectiveMissionStarts } from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import type {
  MissionReadiness,
  StartedMission,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';

/** A draft for Goodie, whose bench list holds only Mini, for a person whose default is Studio. */
class Drafts {
  static goodie(
    starts: ObjectiveMissionStarts = new SilentStarts(),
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
    return new MissionStartDraftSvelte({ offer, starts });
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
class HeldStarts implements ObjectiveMissionStarts {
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
}

afterEach(() => vi.restoreAllMocks());

describe('MissionStartDraftSvelte.check', () => {
  it('drops an answer overtaken by a newer question', async () => {
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    const older = draft.check();
    draft.chooseTickets(2);
    const newer = draft.check();

    starts.answer(1, 'pass');
    await newer;
    starts.answer(0, 'fail');
    await older;

    expect(draft.checks.map(({ status }) => status)).toEqual(['pass']);
    expect(draft.checking).toBe(false);
  });

  it('marks a rejected check as failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    const asked = draft.check();

    starts.questions[0]?.reject(new Error('down'));
    await asked;

    expect(draft.checkFailed).toBe(true);
    expect(draft.canStart).toBe(false);
  });
});

describe('MissionStartDraftSvelte.canStart', () => {
  it.each([
    { given: 'passing checks and a reviewer', status: 'pass', logins: ['ada'] },
    { given: 'a failing check', status: 'fail', logins: ['ada'] },
    { given: 'no reviewers', status: 'pass', logins: [] },
  ] as const)('answers for $given', async ({ status, logins }) => {
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    for (const login of logins) draft.addLogin(login);
    const asked = draft.check();

    starts.answer(0, status);
    await asked;

    expect(draft.canStart).toBe(status === 'pass' && logins.length > 0);
  });
});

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
