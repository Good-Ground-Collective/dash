import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlMissionStartAction,
  type MissionStartActionEvent,
} from '#lib/server/objectives/mission-start/mission-start-action.ts';

const action = new MissionControlMissionStartAction({
  apiBaseUrl: 'https://api.example.test',
});

const threadId = 'd0000000-0000-4000-8000-000000000001';
const agentId = 'a0000000-0000-4000-8000-000000000001';

const startVisitPropsSchema = z.object({
  answer: z.custom<() => Response>((value) => value instanceof Function),
  tickets: z.string().default('3'),
  hostConfirmed: z.string().optional(),
  network: z.string().optional(),
  repository: z.string().optional(),
});

/** One submit of the Start mission form, recording what reached Mission Control. */
class StartVisit {
  readonly bodies: unknown[] = [];
  private readonly props: z.infer<typeof startVisitPropsSchema>;

  constructor(props: z.input<typeof startVisitPropsSchema>) {
    this.props = startVisitPropsSchema.parse(props);
  }

  get event(): MissionStartActionEvent {
    const form = new FormData();
    form.set('agentId', agentId);
    form.set('benchId', '');
    form.set('claudeTokenId', '');
    form.append('trustedLogins', 'ada');
    form.append('trustedLogins', 'coderabbitai[bot]');
    form.set('baseBranch', 'main');
    form.set('ticketsInFlight', this.props.tickets);
    if (this.props.hostConfirmed !== undefined) {
      form.set('hostConfirmed', this.props.hostConfirmed);
    }
    if (this.props.network !== undefined) {
      form.set('network', this.props.network);
    }
    if (this.props.repository !== undefined) {
      form.set('repository', this.props.repository);
    }
    return {
      params: { id: 'E_1' },
      request: new Request('http://localhost/objectives/E_1', {
        method: 'POST',
        body: form,
      }),
      fetch: async (_input, init) => {
        this.bodies.push(JSON.parse(String(init?.body)));
        return this.props.answer();
      },
    };
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlMissionStartAction', () => {
  it('starts the mission and opens its chat, leaving an unchosen bench out', async () => {
    const visit = new StartVisit({
      answer: () =>
        Response.json({ threadId, taskId: threadId }, { status: 201 }),
    });

    await expect(action.startMission(visit.event)).rejects.toMatchObject({
      status: 303,
      location: `/tasks/${threadId}`,
    });
    expect(visit.bodies).toEqual([
      {
        agentId,
        trustedLogins: ['ada', 'coderabbitai[bot]'],
        baseBranch: 'main',
        ticketsInFlight: 3,
      },
    ]);
  });

  it('opens the running mission’s chat when one is already running', async () => {
    const { event } = new StartVisit({
      answer: () =>
        Response.json(
          { code: 'MISSION_ALREADY_RUNNING', threadId, taskId: threadId },
          { status: 409 },
        ),
    });

    await expect(action.startMission(event)).rejects.toMatchObject({
      status: 303,
      location: `/tasks/${threadId}`,
    });
  });

  it('words any other refusal', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { event } = new StartVisit({
      answer: () =>
        Response.json({ code: 'MISSION_TOO_LARGE' }, { status: 409 }),
    });

    await expect(action.startMission(event)).resolves.toMatchObject({
      status: 409,
      data: {
        missionStart: {
          message: 'That bench hasn’t the slots for this many tickets.',
        },
      },
    });
  });
});

describe('MissionControlMissionStartAction tickets in flight', () => {
  it.each(['', '0', '2.5'])(
    'refuses %j tickets in flight without asking Mission Control',
    async (tickets) => {
      const visit = new StartVisit({
        answer: () => Response.json({}),
        tickets,
      });

      await expect(action.startMission(visit.event)).resolves.toMatchObject({
        status: 400,
      });
      expect(visit.bodies).toEqual([]);
    },
  );
});

describe('MissionControlMissionStartAction on a colleague’s Personal bench', () => {
  it('says a colleague’s Personal bench is Personal', async () => {
    const { event } = new StartVisit({
      answer: () =>
        Response.json({ code: 'TASK_BENCH_PERSONAL' }, { status: 409 }),
    });

    await expect(action.startMission(event)).resolves.toMatchObject({
      status: 409,
      data: {
        missionStart: {
          message: 'That bench is Personal to the person who paired it.',
        },
      },
    });
  });
});

describe('MissionControlMissionStartAction on a run on the host', () => {
  it.each([
    ['true', true],
    ['false', undefined],
    ['on', undefined],
    ['TRUE', undefined],
    ['', undefined],
  ])('sends the field %j as %j', async (hostConfirmed, sent) => {
    const visit = new StartVisit({
      answer: () =>
        Response.json({ threadId, taskId: threadId }, { status: 201 }),
      hostConfirmed,
    });

    await expect(action.startMission(visit.event)).rejects.toMatchObject({
      status: 303,
    });
    expect(
      z.object({ hostConfirmed: z.boolean().optional() }).parse(visit.bodies[0])
        .hostConfirmed,
    ).toBe(sent);
  });

  it.each([
    ['local', 'local'],
    ['internet', undefined],
    ['Local', undefined],
    ['on', undefined],
    ['', undefined],
  ])('sends the network field %j as %j', async (network, sent) => {
    const visit = new StartVisit({
      answer: () =>
        Response.json({ threadId, taskId: threadId }, { status: 201 }),
      network,
    });

    await expect(action.startMission(visit.event)).rejects.toMatchObject({
      status: 303,
    });
    expect(
      z.object({ network: z.string().optional() }).parse(visit.bodies[0])
        .network,
    ).toBe(sent);
  });

  it.each([
    ['TASK_HOST_NEEDS_MAC', 'This mission needs a Mac bench.'],
    [
      'TASK_HOST_NOT_CONFIRMED',
      'This mission runs on the Mac itself and needs your confirmation.',
    ],
  ])('words %s', async (code, message) => {
    const { event } = new StartVisit({
      answer: () => Response.json({ code }, { status: 409 }),
    });

    await expect(action.startMission(event)).resolves.toMatchObject({
      status: 409,
      data: { missionStart: { message } },
    });
  });
});

describe('MissionControlMissionStartAction on a picked repository', () => {
  it.each([
    ['orchard/sync', 'orchard/sync'],
    ['', undefined],
  ])('sends the repository field %j as %j', async (repository, sent) => {
    const visit = new StartVisit({
      answer: () =>
        Response.json({ threadId, taskId: threadId }, { status: 201 }),
      repository,
    });

    await expect(action.startMission(visit.event)).rejects.toMatchObject({
      status: 303,
    });
    expect(
      z.object({ repository: z.string().optional() }).parse(visit.bodies[0])
        .repository,
    ).toBe(sent);
  });

  it.each([
    ['MISSION_REPOSITORY_REQUIRED', 422, 'Choose a repository.'],
    ['MISSION_REPOSITORY_UNAVAILABLE', 422, 'That repository isn’t available.'],
    [
      'MISSION_REPOSITORY_NOT_COVERED',
      409,
      'The agent’s GitHub identity doesn’t cover that repository.',
    ],
    ['MISSION_BASE_BRANCH_REQUIRED', 422, 'Choose a base branch.'],
    [
      'AGENT_GITHUB_APP_NOT_CONNECTED',
      404,
      'That agent has no GitHub identity.',
    ],
    ['AGENT_GITHUB_APP_REFUSED', 409, 'GitHub refused the agent’s identity.'],
    ['GITHUB_UNREACHABLE', 502, 'GitHub didn’t answer. Try again.'],
  ])('words %s', async (code, status, message) => {
    const { event } = new StartVisit({
      answer: () => Response.json({ code }, { status }),
    });

    await expect(action.startMission(event)).resolves.toMatchObject({
      status,
      data: { missionStart: { message } },
    });
  });
});
