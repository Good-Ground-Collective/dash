import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlWorkspaceInvitesLoader } from '#lib/server/workspaces/workspace-invites-loader.ts';

const loader = new MissionControlWorkspaceInvitesLoader({
  apiBaseUrl: 'https://api.example.test',
});

const viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  image: null,
};

class Visit {
  static async to(props: { answer: () => Response; signedOut?: boolean }) {
    return loader.page({
      fetch: async () => props.answer(),
      parent: async () => ({
        viewer: props.signedOut === true ? null : viewer,
        recoveryCodes: null,
      }),
    });
  }

  static refused(status: number, code: string): () => Response {
    return () => Response.json({ code }, { status });
  }
}

describe('WorkspaceInvitesLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads the open invites', async () => {
    const invites = [
      { id: 'i1', role: 'member', expiresAt: '2027-01-01T00:00:00.000Z' },
    ];

    await expect(
      Visit.to({ answer: () => Response.json({ invites }) }),
    ).resolves.toEqual({
      workspaceInvites: { status: 'loaded', invites },
    });
  });

  it('sends a signed-out visitor to sign in', async () => {
    await expect(
      Visit.to({ answer: () => Response.json({}), signedOut: true }),
    ).rejects.toMatchObject({ status: 303, location: '/sign-in' });
  });

  it('sends a session Mission Control no longer knows to sign in', async () => {
    await expect(
      Visit.to({ answer: Visit.refused(401, 'WORKSPACE_SIGN_IN_REQUIRED') }),
    ).rejects.toMatchObject({ status: 303, location: '/sign-in' });
  });

  it.each([
    [403, 'WORKSPACE_PERMISSION_DENIED', 'not-allowed'],
    [409, 'NO_ACTIVE_WORKSPACE', 'no-active-workspace'],
  ])('answers %i %s as %s', async (status, code, state) => {
    await expect(
      Visit.to({ answer: Visit.refused(status, code) }),
    ).resolves.toEqual({
      workspaceInvites: { status: state },
    });
  });

  it('answers unavailable, and warns, for any other failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      Visit.to({ answer: () => new Response('down', { status: 503 }) }),
    ).resolves.toEqual({ workspaceInvites: { status: 'unavailable' } });
    expect(warn).toHaveBeenCalledOnce();
  });
});
