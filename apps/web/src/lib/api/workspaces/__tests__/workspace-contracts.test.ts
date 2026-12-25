import { describe, expect, it } from 'vitest';
import { myWorkspacesSchema } from '#lib/api/workspaces/workspace-contracts.ts';

const workspace = { id: 'w1', name: 'Good Ground Collective', role: 'owner' };

describe('myWorkspacesSchema', () => {
  it('reads a workspace reported without permissions as having none', () => {
    expect(
      myWorkspacesSchema.parse({
        workspaces: [workspace],
        activeWorkspaceId: 'w1',
      }),
    ).toEqual({
      workspaces: [{ ...workspace, permissions: [] }],
      activeWorkspaceId: 'w1',
    });
  });

  it('keeps the permissions it is given and drops fields it does not know', () => {
    expect(
      myWorkspacesSchema.parse({
        workspaces: [
          { ...workspace, permissions: ['members:manage'], plan: 'free' },
        ],
        activeWorkspaceId: null,
        invitations: [],
      }),
    ).toEqual({
      workspaces: [{ ...workspace, permissions: ['members:manage'] }],
      activeWorkspaceId: null,
    });
  });
});
