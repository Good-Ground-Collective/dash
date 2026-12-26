import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { NewWorkspaceCreation } from '#lib/workspaces/workspace-creation.ts';

const refusal = new MissionControlError({
  path: 'api/workspaces',
  status: 503,
});

const creatingPropsSchema = z.object({ switched: z.boolean() });

class Creating {
  readonly switches: string[] = [];
  created = 0;
  switchRefused = false;

  private readonly switched: boolean;

  constructor(props: z.input<typeof creatingPropsSchema>) {
    this.switched = creatingPropsSchema.parse(props).switched;
  }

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
    const creating = new Creating({ switched: true });

    await expect(
      creating.creation().create({ name: 'Engines' }),
    ).resolves.toEqual({ kind: 'switched' });
    expect(creating.switches).toEqual([]);
  });

  it('tries the switch itself when the session didn’t move', async () => {
    const creating = new Creating({ switched: false });

    await expect(
      creating.creation().create({ name: 'Engines' }),
    ).resolves.toEqual({ kind: 'switched' });
    expect(creating.switches).toEqual(['w2']);
  });

  it('keeps the workspace it made when the switch is refused, and switches without making another', async () => {
    const creating = new Creating({ switched: false });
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
