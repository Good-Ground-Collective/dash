import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlMissionPrepareAction,
  type MissionPrepareActionEvent,
} from '#lib/server/objectives/mission-start/mission-prepare-action.ts';

const action = new MissionControlMissionPrepareAction({
  apiBaseUrl: 'https://api.example.test',
});

const threadId = 'd0000000-0000-4000-8000-000000000001';
const agentId = 'a0000000-0000-4000-8000-000000000001';

/** One press of Prepare in chat, recording what reached Mission Control. */
class PrepareVisit {
  readonly bodies: unknown[] = [];
  private readonly fields: Record<string, string>;
  private readonly answer: () => Response;

  constructor(props: {
    answer: () => Response;
    fields?: Record<string, string>;
  }) {
    this.answer = props.answer;
    this.fields = { agentId, benchId: '', ...props.fields };
  }

  get event(): MissionPrepareActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.fields)) {
      form.set(name, value);
    }
    return {
      params: { id: 'E_1' },
      request: new Request('http://localhost/objectives/E_1', {
        method: 'POST',
        body: form,
      }),
      fetch: async (_input, init) => {
        this.bodies.push(JSON.parse(String(init?.body)));
        return this.answer();
      },
    };
  }

  static opened(): Response {
    return Response.json({ threadId, taskId: threadId }, { status: 201 });
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlMissionPrepareAction', () => {
  it('opens the chat, leaving unchosen fields out', async () => {
    const visit = new PrepareVisit({
      answer: PrepareVisit.opened,
      fields: { repository: '' },
    });

    await expect(action.prepareMission(visit.event)).rejects.toMatchObject({
      status: 303,
      location: `/tasks/${threadId}`,
    });
    expect(visit.bodies).toEqual([{ agentId }]);
  });

  it('sends the local network and the picked repository', async () => {
    const visit = new PrepareVisit({
      answer: PrepareVisit.opened,
      fields: { network: 'local', repository: 'orchard/sync' },
    });

    await expect(action.prepareMission(visit.event)).rejects.toMatchObject({
      status: 303,
    });
    expect(visit.bodies).toEqual([
      { agentId, network: 'local', repository: 'orchard/sync' },
    ]);
  });

  it('refuses a press with no agent without asking Mission Control', async () => {
    const visit = new PrepareVisit({
      answer: PrepareVisit.opened,
      fields: { agentId: '' },
    });

    await expect(action.prepareMission(visit.event)).resolves.toMatchObject({
      status: 400,
    });
    expect(visit.bodies).toEqual([]);
  });
});

describe('MissionControlMissionPrepareAction refusals', () => {
  it.each([
    [
      'AGENT_GITHUB_APP_NOT_CONNECTED',
      404,
      'That agent has no GitHub identity.',
    ],
    ['BENCH_NOT_FOUND', 404, 'That bench is gone. Reload to see the latest.'],
    ['PREPARATION_REPOSITORY_REQUIRED', 422, 'Choose a repository.'],
    ['TASK_BENCH_CANNOT_CHAT', 422, 'That bench can’t run chats yet.'],
    ['GITHUB_UNREACHABLE', 502, 'GitHub didn’t answer. Try again.'],
  ])('words %s', async (code, status, message) => {
    const { event } = new PrepareVisit({
      answer: () => Response.json({ code }, { status }),
    });

    await expect(action.prepareMission(event)).resolves.toMatchObject({
      status,
      data: { missionPreparation: { message } },
    });
  });

  it('words an unknown refusal generally', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { event } = new PrepareVisit({
      answer: () => Response.json({ code: 'NEW_CODE' }, { status: 409 }),
    });

    await expect(action.prepareMission(event)).resolves.toMatchObject({
      status: 409,
      data: {
        missionPreparation: {
          message: 'Mission Control didn’t start that chat. Try again.',
        },
      },
    });
  });
});
