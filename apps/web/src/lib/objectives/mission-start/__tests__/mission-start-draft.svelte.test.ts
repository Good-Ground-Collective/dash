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
      repositories: [],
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
class HostDrafts {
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

afterEach(() => vi.restoreAllMocks());

describe('MissionStartDraftSvelte.check', () => {
  it('drops an answer overtaken by a newer question', async () => {
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    const older = draft.check();
    draft.chooseTickets(2);
    const newer = draft.check();

    starts.answer(1, 'pass');
    expect(await newer).toBe(true);
    starts.answer(0, 'fail');
    expect(await older).toBe(false);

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

describe('MissionStartDraftSvelte.hostConfirmed', () => {
  it('starts off and holds Start back for a mission marked for a host', async () => {
    const { draft } = await HostDrafts.answered('warn');

    expect(draft.requiresHost).toBe(true);
    expect(draft.hostConfirmed).toBe(false);
    expect(draft.canStart).toBe(false);
  });

  it('lets the mission start once confirmed, until it is switched off', async () => {
    const { draft } = await HostDrafts.confirmed();

    expect(draft.hostConfirmed).toBe(true);
    expect(draft.canStart).toBe(true);

    draft.confirmHost(false);

    expect(draft.canStart).toBe(false);
  });

  it.each(['agent', 'bench'])('is withdrawn by another %s', async (choice) => {
    const { draft } = await HostDrafts.confirmed();

    if (choice === 'agent') draft.pickAgent('triage');
    else draft.pickBench('studio');

    expect(draft.hostConfirmed).toBe(false);
    expect(draft.canStart).toBe(false);
  });

  it.each(['agent', 'bench'])(
    'does not come back when the %s is changed and changed back',
    async (choice) => {
      const { draft } = await HostDrafts.confirmed();
      const pick = (id: string): void =>
        choice === 'agent' ? draft.pickAgent(id) : draft.pickBench(id);
      const first = choice === 'agent' ? draft.agentId : draft.benchId;

      pick('studio');
      pick(first);

      expect(draft.checking).toBe(false);
      expect(draft.hostConfirmed).toBe(false);
      expect(draft.canStart).toBe(false);
    },
  );
});

describe('MissionStartDraftSvelte.hostConfirmed across checks', () => {
  it('counts a new check of the same choices as loading, keeping the last checks', async () => {
    const { draft } = await HostDrafts.confirmed();

    void draft.check();

    expect(draft.checking).toBe(true);
    expect(draft.checks).toHaveLength(1);
    expect(draft.hostConfirmed).toBe(false);
    expect(draft.canStart).toBe(false);
    draft.confirmHost(true);
    expect(draft.hostConfirmed).toBe(false);
  });

  it('is not carried to an answer marking other work', async () => {
    const { draft, starts } = await HostDrafts.confirmed();

    const asked = draft.check();
    starts.answerHost(1, 'warn', 'acme/app#9');
    await asked;

    expect(draft.requiresHost).toBe(true);
    expect(draft.hostConfirmed).toBe(false);
    expect(draft.canStart).toBe(false);
  });

  it('is withdrawn by a failed check, and ignored after it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { draft, starts } = await HostDrafts.confirmed();

    const asked = draft.check();
    starts.questions[1]?.reject(new Error('down'));
    await asked;
    draft.confirmHost(true);

    expect(draft.checkFailed).toBe(true);
    expect(draft.hostConfirmed).toBe(false);
    expect(draft.canStart).toBe(false);
  });

  it.each(['pass', 'fail'] as const)(
    'ignores a confirmation when the host check is %s',
    async (status) => {
      const { draft } = await HostDrafts.answered(status);

      draft.confirmHost(true);

      expect(draft.hostConfirmed).toBe(false);
      expect(draft.canStart).toBe(status === 'pass');
    },
  );

  it('takes only the latest answer of two checks of the same choices', async () => {
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    draft.addLogin('ada');
    const older = draft.check();
    const newer = draft.check();

    starts.answerHost(0, 'pass');
    expect(await older).toBe(false);

    expect(draft.checking).toBe(true);
    expect(draft.canStart).toBe(false);

    starts.answerHost(1, 'warn');
    expect(await newer).toBe(true);

    expect(draft.requiresHost).toBe(true);
    expect(draft.canStart).toBe(false);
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

describe('MissionStartDraftSvelte.localNetwork', () => {
  it('starts off, and holds the choice', async () => {
    const { draft } = await HostDrafts.answered('pass');

    expect(draft.localNetwork).toBe(false);
    draft.chooseLocalNetwork(true);

    expect(draft.localNetwork).toBe(true);
  });

  it.each([
    { status: 'pass', offered: true },
    { status: 'warn', offered: false },
    { status: 'fail', offered: false },
  ] as const)(
    'follows a $status host check, also while newer choices are checked',
    async ({ status, offered }) => {
      const { draft } = await HostDrafts.answered(status);
      draft.chooseLocalNetwork(true);

      expect(draft.offersLocalNetwork).toBe(offered);
      expect(draft.localNetwork).toBe(offered);
      draft.chooseTickets(2);
      void draft.check();

      expect(draft.checking).toBe(true);
      expect(draft.offersLocalNetwork).toBe(offered);
      expect(draft.localNetwork).toBe(offered);
    },
  );

  it('is offered when the answer has no host check', async () => {
    const starts = new HeldStarts();
    const draft = Drafts.goodie(starts);
    const asked = draft.check();

    starts.answer(0, 'pass');
    await asked;

    expect(draft.offersLocalNetwork).toBe(true);
  });
});

describe('MissionStartDraftSvelte.localNetwork without an answer', () => {
  it('is off, and not offered, before readiness is first answered', () => {
    const draft = Drafts.goodie(new HeldStarts());
    draft.chooseLocalNetwork(true);

    void draft.check();

    expect(draft.offersLocalNetwork).toBe(false);
    expect(draft.localNetwork).toBe(false);
  });

  it('is off, and not offered, after a failed check and while it is retried', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { draft, starts } = await HostDrafts.answered('pass');
    draft.chooseLocalNetwork(true);
    const asked = draft.check();

    starts.questions[1]?.reject(new Error('down'));
    await asked;

    expect(draft.localNetwork).toBe(false);
    void draft.check();

    expect(draft.checking).toBe(true);
    expect(draft.offersLocalNetwork).toBe(false);
    expect(draft.localNetwork).toBe(false);
  });
});
