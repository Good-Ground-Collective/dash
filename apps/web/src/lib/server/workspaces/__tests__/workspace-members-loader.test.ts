import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlWorkspaceMembersLoader } from '#lib/server/workspaces/workspace-members-loader.ts';

const loader = new MissionControlWorkspaceMembersLoader({
  apiBaseUrl: 'https://api.example.test',
});

const viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  image: null,
};

class Visit {
  static acting(activeWorkspaceId: string | null) {
    return {
      workspaces: [
        { id: 'w1', name: 'Engines', role: 'member', permissions: [] },
      ],
      activeWorkspaceId,
    };
  }

  static async to(props: {
    answer?: (url: string) => Response;
    workspaces?: ReturnType<typeof Visit.acting> | null;
    signedOut?: boolean;
  }) {
    return loader.page({
      fetch: async (input) =>
        props.answer?.(String(input)) ?? Response.json({ members: [] }),
      parent: async () => ({
        viewer: props.signedOut === true ? null : viewer,
        recoveryCodes: null,
        workspaces:
          props.workspaces === undefined
            ? Visit.acting('w1')
            : props.workspaces,
      }),
    });
  }
}

describe('WorkspaceMembersLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads the members of the active workspace', async () => {
    const members = [{ userId: 'u1', name: 'Ada Lovelace', role: 'member' }];

    await expect(
      Visit.to({
        answer: (url) =>
          url === 'https://api.example.test/api/workspaces/w1/members'
            ? Response.json({ members })
            : new Response(null, { status: 404 }),
      }),
    ).resolves.toEqual({
      workspaceMembers: { status: 'loaded', members },
    });
  });

  it('sends a signed-out visitor to sign in', async () => {
    await expect(Visit.to({ signedOut: true })).rejects.toMatchObject({
      status: 303,
      location: '/sign-in',
    });
  });

  it('sends a session Mission Control no longer knows to sign in', async () => {
    await expect(
      Visit.to({ answer: () => Response.json({}, { status: 401 }) }),
    ).rejects.toMatchObject({ status: 303, location: '/sign-in' });
  });

  it.each([
    ['no workspace is active', Visit.acting(null), 'no-active-workspace'],
    ['the workspaces are unknown', null, 'unavailable'],
  ])('reads nothing when %s', async (_why, workspaces, status) => {
    await expect(Visit.to({ workspaces })).resolves.toEqual({
      workspaceMembers: { status },
    });
  });

  it('answers unavailable, and warns, when the read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      Visit.to({
        answer: () =>
          Response.json({ code: 'WORKSPACE_NOT_FOUND' }, { status: 404 }),
      }),
    ).resolves.toEqual({ workspaceMembers: { status: 'unavailable' } });
    expect(warn).toHaveBeenCalledOnce();
  });
});
