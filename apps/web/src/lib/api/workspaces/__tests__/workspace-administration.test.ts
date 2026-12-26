import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpWorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';

const baseUrl = 'https://api.example.test/mc';

const missionControlPropsSchema = z.object({
  response: z.custom<() => Response>((value) => value instanceof Function),
});

class MissionControl {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  readonly client: HttpWorkspaceAdministration;

  constructor(props: z.input<typeof missionControlPropsSchema>) {
    const { response } = missionControlPropsSchema.parse(props);
    this.client = new HttpWorkspaceAdministration({
      baseUrl,
      fetch: async (input, init) => {
        this.calls.push({ url: String(input), init });
        return response();
      },
    });
  }

  static serving(response: () => Response): MissionControl {
    return new MissionControl({ response });
  }
}

describe('HttpWorkspaceAdministration', () => {
  it('creates a workspace by name', async () => {
    const created = { workspaceId: 'w2', switched: false };
    const { calls, client } = MissionControl.serving(() =>
      Response.json(created, { status: 201 }),
    );

    await expect(client.create({ name: 'Engines' })).resolves.toEqual(created);
    expect(calls[0]?.url).toBe(`${baseUrl}/api/workspaces`);
    expect(calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: '{"name":"Engines"}',
    });
  });

  it('lists the members of a workspace, encoding its id', async () => {
    const members = [{ userId: 'u1', name: 'Ada', role: 'owner' }];
    const { calls, client } = MissionControl.serving(() =>
      Response.json({ members }),
    );

    await expect(client.members({ workspaceId: 'w/1 ?' })).resolves.toEqual(
      members,
    );
    expect(calls[0]?.url).toBe(`${baseUrl}/api/workspaces/w%2F1%20%3F/members`);
    expect(calls[0]?.init?.method).toBe('GET');
  });

  it('rejects a failure that is not JSON as Mission Control’s', async () => {
    const { client } = MissionControl.serving(
      () => new Response('<h1>Bad gateway</h1>', { status: 500 }),
    );

    await expect(client.members({ workspaceId: 'w1' })).rejects.toThrow(
      MissionControlError,
    );
    await expect(client.create({ name: 'Engines' })).rejects.toMatchObject({
      status: 500,
    });
  });
});
