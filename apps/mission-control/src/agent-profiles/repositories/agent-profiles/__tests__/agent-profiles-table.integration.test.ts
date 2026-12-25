import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  DeploymentBeforeAgentWorkspaces,
  ada,
  emojiName,
  grace,
  linus,
  longName,
  newer,
  older,
} from '#src/agent-profiles/repositories/agent-profiles/__tests__/support/deployment-before-agent-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)('giving agents a workspace', () => {
  let deployment: DeploymentBeforeAgentWorkspaces | undefined;

  beforeAll(async () => {
    deployment = await DeploymentBeforeAgentWorkspaces.create(
      'dash_test_agent_workspaces',
    );
    await deployment.storeAgentsOfEveryKind();
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('follows the benches, then the founding and the oldest membership, then the founding workspace', async () => {
    await expect(deployment?.agents()).resolves.toEqual([
      {
        id: DeploymentBeforeAgentWorkspaces.agentId(1),
        workspaceId: newer,
        name: 'Benched',
      },
      {
        id: DeploymentBeforeAgentWorkspaces.agentId(2),
        workspaceId: foundingWorkspaceId,
        name: 'Founding',
      },
      {
        id: DeploymentBeforeAgentWorkspaces.agentId(3),
        workspaceId: newer,
        name: 'Oldest membership',
      },
      {
        id: DeploymentBeforeAgentWorkspaces.agentId(4),
        workspaceId: foundingWorkspaceId,
        name: 'No membership',
      },
    ]);
  });

  it('keeps the benches, GitHub Apps and token loans attached', async () => {
    await expect(
      deployment?.rows(
        `select (select count(*)::int from agent_profile_bench) as "benches", (select count(*)::int from agent_github_app) as "githubApps", (select count(*)::int from claude_token_loan) as "loans"`,
      ),
    ).resolves.toEqual([{ benches: 1, githubApps: 1, loans: 1 }]);
  });
});

describe.skipIf(databaseUrl === null)(
  'giving agents a workspace without the founding one',
  () => {
    let deployment: DeploymentBeforeAgentWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeAgentWorkspaces.create(
        'dash_test_agent_workspaces_oldest',
      );
      await deployment.workspace(newer, '2026-02-01T00:00:00Z');
      await deployment.workspace(older, '2026-01-01T00:00:00Z');
      await deployment.store([{ id: 1, name: 'No membership' }]);
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('puts an agent whose creator has no membership in the oldest workspace', async () => {
      await expect(deployment?.agents()).resolves.toEqual([
        {
          id: DeploymentBeforeAgentWorkspaces.agentId(1),
          workspaceId: older,
          name: 'No membership',
        },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'giving agents a workspace where there is none',
  () => {
    let deployment: DeploymentBeforeAgentWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeAgentWorkspaces.create(
        'dash_test_agent_workspaces_none',
      );
      await deployment.store([{ id: 1, name: 'Scout', ownerUserId: grace }]);
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('creates the founding workspace with everyone in it, the first person its owner', async () => {
      await expect(deployment?.agents()).resolves.toEqual([
        {
          id: DeploymentBeforeAgentWorkspaces.agentId(1),
          workspaceId: foundingWorkspaceId,
          name: 'Scout',
        },
      ]);
      await expect(
        deployment?.rows(
          `select user_id as "userId", role from workspace_member order by user_id`,
        ),
      ).resolves.toEqual([
        { userId: ada, role: 'owner' },
        { userId: grace, role: 'member' },
        { userId: linus, role: 'member' },
      ]);
    });
  },
);

const here = foundingWorkspaceId;
/** The agents as the upgrade leaves them after `storeClashingNames`. */
const settled = [
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(1),
    workspaceId: here,
    name: 'Scout (3)',
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(2),
    workspaceId: here,
    name: 'scout',
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(3),
    workspaceId: here,
    name: 'SCOUT (2)',
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(4),
    workspaceId: older,
    name: 'Scout',
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(5),
    workspaceId: here,
    name: longName,
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(6),
    workspaceId: here,
    name: `${'n'.repeat(96)} (2)`,
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(7),
    workspaceId: here,
    name: emojiName,
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(8),
    workspaceId: here,
    name: `${'🤖'.repeat(48)} (2)`,
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(9),
    workspaceId: here,
    name: 'Fixer',
  },
  {
    id: DeploymentBeforeAgentWorkspaces.agentId(10),
    workspaceId: here,
    name: 'fixer (2)',
  },
];

describe.skipIf(databaseUrl === null)(
  'settling agent names that clash in a workspace',
  () => {
    let deployment: DeploymentBeforeAgentWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeAgentWorkspaces.create(
        'dash_test_agent_workspace_names',
      );
      await deployment.storeClashingNames();
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('keeps one name and numbers the others, leaving other workspaces alone and every row in place', async () => {
      await expect(deployment?.agents()).resolves.toEqual(settled);
    });
  },
);
