import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { NewWorkspaceCreation } from '#lib/workspaces/workspace-creation.ts';

const refusal = new MissionControlError({
  path: 'api/workspaces',
  status: 503,
});

class Creating {
  readonly switches: string[] = [];
  created = 0;
  switchRefused = false;

  constructor(private readonly switched: boolean) {}

  creation(): NewWorkspaceCreation {
    return new NewWorkspaceCreation({
      administration: {
        create: async () => {
          this.created += 1;
          return { workspaceId: 'w2', switched: this.switched };
        },
      },
      workspaces: {
        switchTo: (workspaceId: string) => {
          this.switches.push(workspaceId);
          return this.switchRefused
            ? Promise.reject(refusal)
            : Promise.resolve();
        },
      },
    });
  }
}

describe('NewWorkspaceCreation', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('needs no switch when Mission Control already moved the person', async () => {
    const creating = new Creating(true);

    await expect(
      creating.creation().create({ name: 'Engines' }),
    ).resolves.toEqual({ kind: 'switched' });
    expect(creating.switches).toEqual([]);
  });

  it('tries the switch itself when the session didn’t move', async () => {
    const creating = new Creating(false);

    await expect(
      creating.creation().create({ name: 'Engines' }),
    ).resolves.toEqual({ kind: 'switched' });
    expect(creating.switches).toEqual(['w2']);
  });

  it('keeps the workspace it made when the switch is refused, and switches without making another', async () => {
    const creating = new Creating(false);
    creating.switchRefused = true;
    const creation = creating.creation();

    await expect(creation.create({ name: 'Engines' })).resolves.toEqual({
      kind: 'unswitched',
      workspaceId: 'w2',
    });
    creating.switchRefused = false;
    await expect(creation.switchTo({ workspaceId: 'w2' })).resolves.toEqual({
      kind: 'switched',
    });
    expect(creating.created).toBe(1);
  });

  it('says so when nothing was created', async () => {
    const creation = new NewWorkspaceCreation({
      administration: {
        create: () => Promise.reject(refusal),
      },
      workspaces: { switchTo: async () => undefined },
    });

    await expect(creation.create({ name: 'Engines' })).resolves.toEqual({
      kind: 'failed',
    });
  });
});
