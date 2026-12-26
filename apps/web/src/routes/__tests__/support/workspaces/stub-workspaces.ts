/** What an owner may do, as Mission Control lists it. A member holds none of these. */
const ownerPermissions = [
  'workspace:rename',
  'workspace:delete',
  'members:manage',
  'invites:manage',
  'roles:assign',
  'settings:edit',
  'connections:manage',
];

export interface StubWorkspace {
  id: string;
  name: string;
  role: 'owner' | 'member';
  permissions: string[];
}

/** The two workspaces the stubs know. Every invite link leads to the second. */
export class StubWorkspaces {
  static readonly FIRST_ID = '11111111-1111-4111-8111-111111111111';
  static readonly SECOND_ID = '22222222-2222-4222-8222-222222222222';

  static first(role: StubWorkspace['role'] = 'owner'): StubWorkspace {
    return StubWorkspaces.of({
      id: StubWorkspaces.FIRST_ID,
      name: 'Good Ground Collective',
      role,
    });
  }

  static second(role: StubWorkspace['role'] = 'member'): StubWorkspace {
    return StubWorkspaces.of({
      id: StubWorkspaces.SECOND_ID,
      name: 'ThinkLP Staging',
      role,
    });
  }

  /** The workspace as someone holding `role` there sees it. */
  static as(
    workspace: StubWorkspace,
    role: StubWorkspace['role'],
  ): StubWorkspace {
    return StubWorkspaces.of({
      id: workspace.id,
      name: workspace.name,
      role,
    });
  }

  private static of(
    workspace: Omit<StubWorkspace, 'permissions'>,
  ): StubWorkspace {
    return {
      ...workspace,
      permissions: workspace.role === 'owner' ? ownerPermissions : [],
    };
  }
}
