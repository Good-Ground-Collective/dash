import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { AgentCases } from '#src/workspaces/__tests__/support/isolation/cases/agent-cases.ts';
import { AuthCases } from '#src/workspaces/__tests__/support/isolation/cases/auth-cases.ts';
import { ArtifactCases } from '#src/workspaces/__tests__/support/isolation/cases/artifact-cases.ts';
import { ConnectionCases } from '#src/workspaces/__tests__/support/isolation/cases/connection-cases.ts';
import { FeedCases } from '#src/workspaces/__tests__/support/isolation/cases/feed-cases.ts';
import { ManagementCases } from '#src/workspaces/__tests__/support/isolation/cases/management-cases.ts';
import { MixedIdCases } from '#src/workspaces/__tests__/support/isolation/cases/mixed-id-cases.ts';
import { ObjectiveCases } from '#src/workspaces/__tests__/support/isolation/cases/objective-cases.ts';
import { TaskCases } from '#src/workspaces/__tests__/support/isolation/cases/task-cases.ts';
import {
  coveredElsewhere,
  machineRoutes,
  pairingAuthEndpoints,
  personalAuthEndpoints,
  personalRoutes,
} from '#src/workspaces/__tests__/support/isolation/cases/unchecked-routes.ts';
import { IsolationCaller } from '#src/workspaces/__tests__/support/isolation/isolation-caller.ts';
import { IsolationChecks } from '#src/workspaces/__tests__/support/isolation/isolation-checks.ts';
import { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import { SourceRoutes } from '#src/workspaces/__tests__/support/isolation/source-routes.ts';
import { IsolationWorld } from '#src/workspaces/__tests__/support/isolation/world/isolation-world.ts';

const databaseUrl = inject('databaseUrl');

/** Each case empties and refills every table, which can outlast the default limits when the whole suite runs at once. */
const limits = { testTimeout: 60_000, hookTimeout: 60_000 };
vi.setConfig(limits);

const groups = [
  AgentCases,
  ArtifactCases,
  AuthCases,
  ConnectionCases,
  FeedCases,
  ManagementCases,
  MixedIdCases,
  ObjectiveCases,
  TaskCases,
];
const reads = groups.flatMap((group) => group.reads());
const writes = groups.flatMap((group) => group.writes());
/**
 * The lists of workspace data. A count, a flag or a total can give another workspace away without
 * naming it, so each is compared with its answer once that workspace is gone.
 */
const sameWithout = reads.filter(({ list }) => list);
const checked = [...reads, ...writes].map(({ route }) => route);

/**
 * How many routes each file registers with a path the source scan can't read. The served list
 * covers them; a new one must show up there before its count is raised here.
 */
const builtPaths = {
  'agent-profiles/exposures/agent-github-app-routes/agent-github-app-routes.ts': 2,
  'agent-profiles/exposures/agent-profile-routes/agent-profile-routes.ts': 5,
  'agent-profiles/exposures/claude-token-routes/claude-token-routes.ts': 5,
  'auth/exposures/auth-handler/auth-handler-routes.ts': 1,
  'connections/exposures/accounts-routes/accounts-routes.ts': 2,
  'connections/exposures/connect-routes/connect-routes.ts': 2,
  'connections/exposures/connect-status-routes/connect-status-routes.ts': 1,
  'connections/exposures/jira-webhook-routes/jira-webhook-routes.ts': 1,
  'connections/exposures/webhook-routes/webhook-routes.ts': 1,
  'github-feed/exposures/review-bot-routes/review-bot-routes.ts': 2,
  'github-feed/exposures/review-snooze-routes/review-snooze-routes.ts': 2,
  'github-feed/exposures/ticket-link-rule-routes/ticket-link-rule-routes.ts': 3,
  'github-feed/exposures/watched-check-routes/watched-check-routes.ts': 5,
  'tasks/missions/exposures/mission-run-control-routes/mission-run-control-routes.ts': 1,
} satisfies Record<string, number>;

const directions = [
  {
    target: 'a' as const,
    member: 'ada' as const,
    foreign: ['bea' as const, 'cy' as const],
  },
  { target: 'b' as const, member: 'bea' as const, foreign: ['ada' as const] },
];

let server: IsolationServer;
let world: IsolationWorld;
let caller: IsolationCaller;

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  server = await IsolationServer.start({
    serverUrl: databaseUrl,
    name: 'dash_test_workspace_isolation',
  });
  world = new IsolationWorld({ database: server.database });
  caller = new IsolationCaller({ server, world });
  await world.reset();
}, 120_000);

afterAll(async () => {
  await server?.stop();
});

describe.skipIf(databaseUrl === null)('the route inventory', () => {
  it('lists every served route once, and no route that is not served', () => {
    const listed = [
      ...new Set(checked.filter((route) => !route.includes(' /api/auth/'))),
      ...Object.keys(personalRoutes),
      ...Object.keys(machineRoutes),
      ...Object.keys(coveredElsewhere),
    ];
    const served = new Set(server.routes);

    expect({
      unlisted: [...served].filter((route) => !listed.includes(route)),
      notServed: listed.filter((route) => !served.has(route)),
      twice: listed.filter((route, index) => listed.indexOf(route) !== index),
    }).toEqual({ unlisted: [], notServed: [], twice: [] });
  });

  it('serves every route the source registers, whatever settings guard it', () => {
    const served = new Set(server.routes);

    expect(
      SourceRoutes.written().filter((route) => !served.has(route)),
    ).toEqual([]);
    expect(SourceRoutes.built()).toEqual(builtPaths);
  });

  it('lists every endpoint Better Auth serves once, and none it doesn’t', () => {
    const listed = [
      ...new Set(checked.filter((route) => route.includes(' /api/auth/'))),
      ...Object.keys(personalAuthEndpoints),
      ...Object.keys(pairingAuthEndpoints),
    ];
    const served = server.authEndpoints();

    expect({
      unlisted: served.filter((endpoint) => !listed.includes(endpoint)),
      notServed: listed.filter((endpoint) => !served.includes(endpoint)),
      twice: listed.filter(
        (endpoint, index) => listed.indexOf(endpoint) !== index,
      ),
    }).toEqual({ unlisted: [], notServed: [], twice: [] });
  });
});

describe.skipIf(databaseUrl === null).each(directions)(
  'calls about workspace $target from outside it',
  (direction) => {
    let checks: IsolationChecks;

    beforeAll(async () => {
      await world.reset();
      checks = new IsolationChecks({ server, world, caller, ...direction });
    });

    it.each(IsolationChecks.titled(reads))(
      'reads %s%s',
      (_route, _detail, route) => checks.read(route),
    );

    it.each(IsolationChecks.titled(sameWithout))(
      'lists %s%s the same with and without the other workspace',
      (_route, _detail, route) => checks.answersTheSameWithout(route),
    );

    it('tells a workspace with no connection that it has none', () =>
      checks.checklistIgnoresTheOtherWorkspace());

    it.each(IsolationChecks.titled(writes))(
      'writes %s%s',
      (_route, _detail, route) => checks.write(route),
    );
  },
);
