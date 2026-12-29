import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { StubPerson } from '#support/stub-request.ts';
import {
  type StubWorkspace,
  StubWorkspaces,
} from '#support/workspaces/stub-workspaces.ts';
import {
  type StubMemberships,
  WorkspaceInvitesStub,
} from '#support/workspaces/workspace-invites-stub.ts';
import {
  type StubOwnMemberships,
  WorkspaceMembersStub,
} from '#support/workspaces/workspace-members-stub.ts';
import { WorkspaceSettingsStub } from '#support/workspaces/workspace-settings-stub.ts';

const scenarioSchema = z.enum([
  'no-workspaces',
  'one-workspace',
  'two-workspaces',
  'no-active-workspace',
  'member',
  'co-owned',
  'unavailable',
  'switch-refused',
]);

const choiceSchema = z.object({ workspaceId: z.string() });

interface WorkspacesAnswer {
  status: number;
  body: object | null;
}

export const workspacesStubPropsSchema = z.object({
  account: z.custom<() => StubPerson | null>(
    (value) => value instanceof Function,
  ),
  stale: z.custom<() => boolean>((value) => value instanceof Function),
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

/**
 * Stands in for `/api/workspaces`: `mine`, `active`, creating one, the invites
 * `WorkspaceInvitesStub` answers, `settings` through `WorkspaceSettingsStub` and the routes
 * `WorkspaceMembersStub` answers. The person owns
 * one workspace until `POST /api/workspaces/__stub/scenario?name=` says otherwise:
 * `no-workspaces`, `two-workspaces`, `no-active-workspace` (two, acting in neither), `member`
 * (one, which Grace owns), `co-owned` (two, the first of which Grace owns too), `unavailable`
 * (the list fails) or `switch-refused` (two, and every switch answers 404, as it does after
 * creating one).
 */
export class WorkspacesStub implements StubMemberships, StubOwnMemberships {
  readonly invites = new WorkspaceInvitesStub({ memberships: this });
  private readonly members: WorkspaceMembersStub;
  private readonly settings: WorkspaceSettingsStub;
  private scenario: z.infer<typeof scenarioSchema> = 'one-workspace';
  private joined: StubWorkspace[] = [StubWorkspaces.first()];
  private activeId: string | null = StubWorkspaces.FIRST_ID;

  constructor(props: z.input<typeof workspacesStubPropsSchema>) {
    const { account, stale, publish } = workspacesStubPropsSchema.parse(props);
    this.settings = new WorkspaceSettingsStub({
      active: () => this.active(),
      publish,
    });
    this.members = new WorkspaceMembersStub({
      memberships: this,
      account,
      stale,
    });
  }

  find(workspaceId: string): StubWorkspace | null {
    return this.joined.find(({ id }) => id === workspaceId) ?? null;
  }

  change(workspace: StubWorkspace): void {
    this.joined = this.joined.map((held) =>
      held.id === workspace.id ? workspace : held,
    );
  }

  forget(workspaceId: string): void {
    this.joined = this.joined.filter(({ id }) => id !== workspaceId);
    if (this.activeId === workspaceId) this.activeId = null;
  }

  reset(): void {
    this.choose('one-workspace');
    this.invites.reset();
    this.settings.reset();
  }

  active(): StubWorkspace | null {
    return this.joined.find(({ id }) => id === this.activeId) ?? null;
  }

  join(workspace: StubWorkspace): void {
    if (this.joined.some(({ id }) => id === workspace.id)) return;
    this.joined = [...this.joined, workspace];
  }

  activate(workspaceId: string): void {
    this.activeId = workspaceId;
  }

  replaceWith(workspace: StubWorkspace): void {
    this.joined = [workspace];
    this.activeId = workspace.id;
  }

  serve(asked: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): WorkspacesAnswer {
    if (asked.pathname === '/api/workspaces/__stub/scenario') {
      this.choose(scenarioSchema.parse(asked.query.get('name')));
      return { status: 200, body: { status: true } };
    }
    if (WorkspaceInvitesStub.handles(asked.pathname)) {
      return this.invites.serve(asked);
    }
    if (!asked.signedIn) {
      return { status: 401, body: { code: 'UNAUTHORIZED' } };
    }
    if (WorkspaceSettingsStub.handles(asked.pathname)) {
      return this.settings.serve(asked);
    }
    if (asked.pathname === '/api/workspaces/active') {
      return this.switchTo(asked.body);
    }
    if (asked.pathname === '/api/workspaces') {
      return this.create(asked.body);
    }
    if (asked.pathname !== '/api/workspaces/mine') {
      return this.members.serve(asked);
    }
    if (this.scenario === 'unavailable') {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    return {
      status: 200,
      body: { workspaces: this.joined, activeWorkspaceId: this.activeId },
    };
  }

  private choose(scenario: z.infer<typeof scenarioSchema>): void {
    this.scenario = scenario;
    this.members.reset(
      scenario === 'member' || scenario === 'co-owned' ? 'owner' : 'member',
    );
    this.joined = WorkspacesStub.joinedIn(scenario);
    const actingInNone =
      scenario === 'no-workspaces' || scenario === 'no-active-workspace';
    this.activeId = actingInNone ? null : StubWorkspaces.FIRST_ID;
  }

  private switchTo(body: string): WorkspacesAnswer {
    const { workspaceId } = choiceSchema.parse(JSON.parse(body));
    const joined = this.joined.some(({ id }) => id === workspaceId);

    if (!joined || this.scenario === 'switch-refused') {
      return { status: 404, body: { code: 'NOT_FOUND' } };
    }
    this.activeId = workspaceId;
    return { status: 204, body: null };
  }

  private create(body: string): WorkspacesAnswer {
    const { name } = z.object({ name: z.string() }).parse(JSON.parse(body));
    const created = {
      ...StubWorkspaces.as(StubWorkspaces.first(), 'owner'),
      id: randomUUID(),
      name,
    };
    this.joined = [...this.joined, created];

    const switched = this.scenario !== 'switch-refused';
    if (switched) this.activeId = created.id;
    return { status: 201, body: { workspaceId: created.id, switched } };
  }

  static handles(pathname: string): boolean {
    return (
      pathname === '/api/workspaces' || pathname.startsWith('/api/workspaces/')
    );
  }

  private static joinedIn(
    scenario: z.infer<typeof scenarioSchema>,
  ): StubWorkspace[] {
    if (scenario === 'no-workspaces') return [];
    if (scenario === 'member') return [StubWorkspaces.first('member')];
    if (scenario === 'one-workspace') return [StubWorkspaces.first()];
    return [StubWorkspaces.first(), StubWorkspaces.second()];
  }
}
