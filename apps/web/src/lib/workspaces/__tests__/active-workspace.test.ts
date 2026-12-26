import { describe, expect, it } from 'vitest';
import { ActiveWorkspace } from '#lib/workspaces/active-workspace.ts';

class Held {
  static workspaces(activeWorkspaceId: string | null, role = 'owner') {
    return {
      workspaces: [
        {
          id: 'w1',
          name: 'Engines',
          role,
          permissions: ['connections:manage'],
        },
      ],
      activeWorkspaceId,
    };
  }
}

describe('ActiveWorkspace', () => {
  it('is the workspace the person acts in', () => {
    expect(ActiveWorkspace.of(Held.workspaces('w1'))?.name).toBe('Engines');
  });

  it('goes by the permissions reported, whatever the role is called', () => {
    expect(
      ActiveWorkspace.permits(
        Held.workspaces('w1', 'member'),
        'connections:manage',
      ),
    ).toBe(true);
    expect(
      ActiveWorkspace.permits(
        Held.workspaces('w1', 'owner'),
        'workspace:delete',
      ),
    ).toBe(false);
  });

  it.each([
    ['unknown', null],
    ['not acting in one', Held.workspaces(null)],
    ['acting in one that isn’t theirs', Held.workspaces('w2')],
  ])('permits nothing when the workspaces are %s', (_why, held) => {
    expect(ActiveWorkspace.of(held)).toBeNull();
    expect(ActiveWorkspace.permits(held, 'connections:manage')).toBe(false);
  });
});
