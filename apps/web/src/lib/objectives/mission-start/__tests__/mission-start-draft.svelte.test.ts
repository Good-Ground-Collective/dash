import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeldStarts } from '#lib/objectives/mission-start/__tests__/support/held-starts.ts';
import { HostDrafts } from '#lib/objectives/mission-start/__tests__/support/host-drafts.ts';
import { MissionStartDrafts } from '#lib/objectives/mission-start/__tests__/support/mission-start-drafts.ts';
import { TicketDrafts } from '#lib/objectives/mission-start/__tests__/support/ticket-drafts.ts';

afterEach(() => vi.restoreAllMocks());

describe('MissionStartDraftSvelte.check', () => {
  it('drops an answer overtaken by a newer question', async () => {
    const starts = new HeldStarts();
    const draft = MissionStartDrafts.goodie(starts);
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
    const draft = MissionStartDrafts.goodie(starts);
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
    const draft = MissionStartDrafts.goodie(starts);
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
    const draft = MissionStartDrafts.goodie(starts);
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
    const draft = MissionStartDrafts.goodie();

    draft.pickBench('studio');

    expect(draft.benchUnassigned).toBe(true);
  });

  it('reads the agent’s own default bench as assigned', () => {
    const draft = MissionStartDrafts.goodie();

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
    const draft = MissionStartDrafts.goodie(starts);
    const asked = draft.check();

    starts.answer(0, 'pass');
    await asked;

    expect(draft.offersLocalNetwork).toBe(true);
  });
});

describe('MissionStartDraftSvelte.localNetwork without an answer', () => {
  it('is off, and not offered, before readiness is first answered', () => {
    const draft = MissionStartDrafts.goodie(new HeldStarts());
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

describe('MissionStartDraftSvelte.ticketReadiness', () => {
  it.each([
    { status: 'fail', helps: undefined, readiness: 'unready' },
    { status: 'fail', helps: false, readiness: 'unready' },
    { status: 'warn', helps: true, readiness: 'unready' },
    { status: 'pass', helps: true, readiness: 'unready' },
    { status: 'warn', helps: false, readiness: 'ready' },
    { status: 'warn', helps: undefined, readiness: 'ready' },
    { status: 'pass', helps: false, readiness: 'ready' },
    { status: 'pass', helps: undefined, readiness: 'ready' },
  ] as const)(
    'reads a $status ticket check with helps $helps as $readiness',
    async ({ status, helps, readiness }) => {
      const { draft, sync } = await TicketDrafts.answered(status, helps);

      expect(draft.ticketReadiness).toBe(readiness);
      expect(sync.asked).toEqual(readiness === 'unready' ? ['E_1'] : []);
    },
  );

  it('is unanswered, asking for no sync, after a failed check', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { draft, starts, sync } = TicketDrafts.held();
    const asked = draft.check();

    starts.questions[0]?.reject(new Error('down'));
    await asked;

    expect(draft.ticketReadiness).toBe('unanswered');
    expect(sync.asked).toEqual([]);
  });
});

describe('MissionStartDraftSvelte tracker sync', () => {
  it('is asked for once, however often the tickets are answered unready', async () => {
    const { draft, starts, sync } = await TicketDrafts.answered('fail');

    const asked = draft.check();
    starts.answerTickets(1, 'fail');
    await asked;

    expect(sync.asked).toEqual(['E_1']);
  });
});

describe('MissionStartDraftSvelte.checkUnlessTicketsReady', () => {
  it('asks again while the tickets are unready', async () => {
    const { draft, starts } = await TicketDrafts.answered('fail');

    void draft.checkUnlessTicketsReady();

    expect(starts.questions).toHaveLength(2);
  });

  it('asks again while the first question is still in flight', () => {
    const { draft, starts } = TicketDrafts.held();
    void draft.check();

    void draft.checkUnlessTicketsReady();

    expect(starts.questions).toHaveLength(2);
  });

  it('asks again after a failed check', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { draft, starts } = TicketDrafts.held();
    const asked = draft.check();
    starts.questions[0]?.reject(new Error('down'));
    await asked;

    void draft.checkUnlessTicketsReady();

    expect(starts.questions).toHaveLength(2);
  });

  it('withdraws the host agreement when unready tickets would still let the mission start', async () => {
    const { draft, starts } = TicketDrafts.held();
    draft.addLogin('ada');
    const asked = draft.check();
    starts.questions[0]?.resolve({
      ready: true,
      checks: [
        { id: 'breakdown', status: 'warn', detail: null },
        { id: 'host', status: 'warn', detail: null },
      ],
      preparation: { helps: true },
    });
    await asked;
    draft.confirmHost(true);
    expect(draft.canStart).toBe(true);

    void draft.checkUnlessTicketsReady();

    expect(starts.questions).toHaveLength(2);
    expect(draft.hostConfirmed).toBe(false);
  });

  it('leaves ready tickets and their host confirmation alone', async () => {
    const { draft, starts } = TicketDrafts.held();
    const asked = draft.check();
    starts.questions[0]?.resolve({
      ready: true,
      checks: [
        { id: 'breakdown', status: 'pass', detail: null },
        { id: 'host', status: 'warn', detail: null },
      ],
    });
    await asked;
    draft.confirmHost(true);

    await draft.checkUnlessTicketsReady();

    expect(starts.questions).toHaveLength(1);
    expect(draft.hostConfirmed).toBe(true);
  });
});
