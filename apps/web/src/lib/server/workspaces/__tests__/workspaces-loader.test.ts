import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlWorkspacesLoader } from '#lib/server/workspaces/workspaces-loader.ts';

const loader = new MissionControlWorkspacesLoader({
  apiBaseUrl: 'https://api.example.test',
});

describe('WorkspacesLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the workspaces Mission Control lists', async () => {
    const mine = {
      workspaces: [{ id: 'w1', name: 'Good Ground Collective', role: 'owner' }],
      activeWorkspaceId: 'w1',
    };

    await expect(
      loader.read({ fetch: async () => Response.json(mine) }),
    ).resolves.toEqual({
      ...mine,
      workspaces: [{ ...mine.workspaces[0], permissions: [] }],
    });
  });

  it('answers null, and warns, when the list can’t be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      loader.read({
        fetch: async () => new Response('down', { status: 503 }),
      }),
    ).resolves.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('answers null quietly for a session Mission Control no longer knows', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      loader.read({
        fetch: async () =>
          Response.json({ code: 'UNAUTHORIZED' }, { status: 401 }),
      }),
    ).resolves.toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });
});
