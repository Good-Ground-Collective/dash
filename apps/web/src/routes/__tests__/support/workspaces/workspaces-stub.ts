import { z } from 'zod';
import {
  type StubWorkspace,
  StubWorkspaces,
} from '#support/workspaces/stub-workspaces.ts';
import {
  type StubMemberships,
  WorkspaceInvitesStub,
} from '#support/workspaces/workspace-invites-stub.ts';

const scenarioSchema = z.enum([
  'no-workspaces',
  'one-workspace',
  'two-workspaces',
  'no-active-workspace',
  'member',
  'unavailable',
  'switch-refused',
]);

const choiceSchema = z.object({ workspaceId: z.string() });

interface WorkspacesAnswer {
  status: number;
  body: object | null;
}

/**
 * Stands in for `/api/workspaces`: `mine`, `active`, and the invites `WorkspaceInvitesStub`
 * answers. The person owns one workspace until `POST /api/workspaces/__stub/scenario?name=` says
 * otherwise: `no-workspaces`, `two-workspaces`, `no-active-workspace` (two, acting in neither),
 * `member` (one, which they can't manage), `unavailable` (the list fails) or `switch-refused` (two,
 * and every switch answers 404).
 */
export class WorkspacesStub implements StubMemberships {
  readonly invites = new WorkspaceInvitesStub({ memberships: this });
  private scenario: z.infer<typeof scenarioSchema> = 'one-workspace';
  private joined: StubWorkspace[] = [StubWorkspaces.first()];
  private activeId: string | null = StubWorkspaces.FIRST_ID;

  reset(): void {
    this.choose('one-workspace');
    this.invites.reset();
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
    if (asked.pathname === '/api/workspaces/active') {
      return this.switchTo(asked.body);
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

  static handles(pathname: string): boolean {
    return pathname.startsWith('/api/workspaces/');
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
