import { z } from 'zod';

const first = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Good Ground Collective',
  role: 'owner',
};
const second = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'ThinkLP Staging',
  role: 'member',
};

const scenarioSchema = z.enum([
  'no-workspaces',
  'one-workspace',
  'two-workspaces',
  'no-active-workspace',
  'unavailable',
  'switch-refused',
]);

const choiceSchema = z.object({ workspaceId: z.string() });

interface WorkspacesAnswer {
  status: number;
  body: object | null;
}

/**
 * Stands in for `/api/workspaces/mine` and `/api/workspaces/active`. The person is in one workspace
 * until `POST /api/workspaces/__stub/scenario?name=` says otherwise: `no-workspaces`,
 * `two-workspaces`, `no-active-workspace` (two, acting in neither), `unavailable` (the list fails)
 * or `switch-refused` (two, and every switch answers 404).
 */
export class WorkspacesStub {
  private scenario: z.infer<typeof scenarioSchema> = 'one-workspace';
  private activeId: string | null = first.id;

  reset(): void {
    this.choose('one-workspace');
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
      body: {
        workspaces: this.joinedWorkspaces(),
        activeWorkspaceId: this.activeId,
      },
    };
  }

  private choose(scenario: z.infer<typeof scenarioSchema>): void {
    this.scenario = scenario;
    const actingInNone =
      scenario === 'no-workspaces' || scenario === 'no-active-workspace';
    this.activeId = actingInNone ? null : first.id;
  }

  private joinedWorkspaces(): (typeof first)[] {
    if (this.scenario === 'no-workspaces') return [];
    return this.scenario === 'one-workspace' ? [first] : [first, second];
  }

  private switchTo(body: string): WorkspacesAnswer {
    const { workspaceId } = choiceSchema.parse(JSON.parse(body));
    const joined = this.joinedWorkspaces().some(({ id }) => id === workspaceId);

    if (!joined || this.scenario === 'switch-refused') {
      return { status: 404, body: { code: 'NOT_FOUND' } };
    }
    this.activeId = workspaceId;
    return { status: 204, body: null };
  }

  static handles(pathname: string): boolean {
    return pathname.startsWith('/api/workspaces/');
  }
}
