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
