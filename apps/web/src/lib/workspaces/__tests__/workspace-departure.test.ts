import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextWorkspaceDeparture } from '#lib/workspaces/workspace-departure.ts';

class Departing {
  readonly switches: string[] = [];

  departure(refused = false): NextWorkspaceDeparture {
    return new NextWorkspaceDeparture({
      workspaces: {
        switchTo: async (workspaceId: string) => {
          this.switches.push(workspaceId);
          if (refused) throw new Error('refused');
        },
      },
    });
  }

  static held(...ids: string[]) {
    return {
      workspaces: ids.map((id) => ({
        id,
        name: id,
        role: 'owner',
        permissions: [],
      })),
      activeWorkspaceId: 'w1',
    };
  }
}

describe('NextWorkspaceDeparture', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('switches to the first workspace that isn’t the one left', async () => {
    const departing = new Departing();

    await departing.departure().moveOn({
      from: 'w1',
      workspaces: Departing.held('w1', 'w2', 'w3'),
    });

    expect(departing.switches).toEqual(['w2']);
  });

  it('switches nowhere when there is none left', async () => {
    const departing = new Departing();

    await departing.departure().moveOn({
      from: 'w1',
      workspaces: Departing.held('w1'),
    });

    expect(departing.switches).toEqual([]);
  });

  it('carries on when the switch is refused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(
      new Departing().departure(true).moveOn({
        from: 'w1',
        workspaces: Departing.held('w1', 'w2'),
      }),
    ).resolves.toBeUndefined();
  });
});
