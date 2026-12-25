import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import { InMemoryWorkspaceInvites } from '#src/workspaces/__tests__/support/invites/in-memory-workspace-invites.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
  type MemoryWorkspaceRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import {
  type InviteStores,
  WorkspaceInviteCases,
} from '#src/workspaces/__tests__/support/invites/workspace-invite-cases.ts';
import { WorkspacesDatabase } from '#src/workspaces/__tests__/support/workspaces-database.ts';
import { DrizzleWorkspaceInviteRepository } from '#src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts';

describe('workspace invites in memory', () => {
  let stores: InviteStores | undefined;
  beforeEach(() => {
    const workspaces = new Array<MemoryWorkspaceRow>();
    const members = new Array<MemoryMemberRow>();
    stores = {
      invites: new InMemoryWorkspaceInvites({ workspaces, members }),
      workspaces: new InMemoryWorkspaces({ workspaces, members }),
    };
  });
  WorkspaceInviteCases.define(() => stores!);
});

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('workspace invites in Postgres', () => {
  let store: WorkspacesDatabase | undefined;
  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await WorkspacesDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_workspace_invites',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });
  WorkspaceInviteCases.define(() => ({
    invites: new DrizzleWorkspaceInviteRepository({
      database: store!.database,
    }),
    workspaces: store!.workspaces,
  }));
});
