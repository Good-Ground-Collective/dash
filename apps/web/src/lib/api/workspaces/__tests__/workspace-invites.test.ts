import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpWorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';

const baseUrl = 'https://api.example.test/mc';
const invite = {
  id: 'i1',
  role: 'member',
  expiresAt: '2027-01-01T00:00:00.000Z',
};

const missionControlPropsSchema = z.object({
  response: z.custom<() => Response>(),
});

class MissionControl {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  readonly client: HttpWorkspaceInvites;

  constructor(props: z.input<typeof missionControlPropsSchema>) {
    const { response } = missionControlPropsSchema.parse(props);
    this.client = new HttpWorkspaceInvites({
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

describe('HttpWorkspaceInvites', () => {
  it('creates an invite for a role', async () => {
    const { calls, client } = MissionControl.serving(() =>
      Response.json({ ...invite, token: 'made-up' }, { status: 201 }),
    );

    await expect(client.create({ role: 'member' })).resolves.toEqual({
      ...invite,
      token: 'made-up',
    });
    expect(calls[0]?.url).toBe(`${baseUrl}/api/workspaces/invites`);
    expect(calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: '{"role":"member"}',
    });
  });

  it('lists the open invites', async () => {
    const { calls, client } = MissionControl.serving(() =>
      Response.json({ invites: [invite] }),
    );

    await expect(client.list()).resolves.toEqual([invite]);
    expect(calls[0]?.init?.credentials).toBe('include');
  });

  it('revokes one by id', async () => {
    const { calls, client } = MissionControl.serving(
      () => new Response(null, { status: 204 }),
    );

    await client.revoke({ id: 'i1' });

    expect(calls[0]?.url).toBe(`${baseUrl}/api/workspaces/invites/i1`);
    expect(calls[0]?.init?.method).toBe('DELETE');
  });

  it('previews with the token in the body, never the address', async () => {
    const offer = { workspaceName: 'Engines', role: 'owner' };
    const { calls, client } = MissionControl.serving(() =>
      Response.json(offer),
    );

    await expect(client.preview({ token: 'made-up' })).resolves.toEqual(offer);
    expect(calls[0]?.url).toBe(`${baseUrl}/api/workspaces/invites/preview`);
    expect(calls[0]?.init?.body).toBe('{"token":"made-up"}');
  });

  it('joins with the token in the body', async () => {
    const joined = { workspaceId: 'w2', switched: false };
    const { calls, client } = MissionControl.serving(() =>
      Response.json(joined),
    );

    await expect(client.join({ token: 'made-up' })).resolves.toEqual(joined);
    expect(calls[0]?.url).toBe(`${baseUrl}/api/workspaces/invites/join`);
  });

  it('rejects with Mission Control’s code', async () => {
    const { client } = MissionControl.serving(() =>
      Response.json({ code: 'INVITE_USED' }, { status: 409 }),
    );

    await expect(client.join({ token: 'made-up' })).rejects.toThrow(
      MissionControlError,
    );
    await expect(client.preview({ token: 'made-up' })).rejects.toMatchObject({
      code: 'INVITE_USED',
    });
  });
});
