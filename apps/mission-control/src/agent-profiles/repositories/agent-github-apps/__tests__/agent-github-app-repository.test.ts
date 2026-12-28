import { setTimeout } from 'node:timers/promises';

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { AgentProfileFixtures } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { AgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/agent-profiles-database.ts';
import { DrizzleAgentGithubAppRepository } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const app = {
  appId: '1234',
  slug: 'acme-agent',
  installationId: '42',
  sealedPrivateKey: 'v1.sealed',
  botLogin: 'acme-agent[bot]',
  checkedAt: new Date('2030-01-01T00:00:00Z'),
};

const databaseUrl = inject('databaseUrl');
let store: AgentProfilesDatabase | undefined;
let apps: DrizzleAgentGithubAppRepository;
let agentProfileId: string;

class Reviewer {
  static key() {
    return { workspaceId: foundingWorkspaceId, agentProfileId };
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentProfilesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_agent_github_apps_test',
    });
    apps = new DrizzleAgentGithubAppRepository({ database: store.database });
  }
});
beforeEach(async () => {
  if (store === undefined) {
    throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
  }
  await store.reset();
  const profile = await store.profiles.create(
    AgentProfileFixtures.adas('Reviewer'),
  );
  agentProfileId = profile.id;
  await apps.save({ ...app, ...Reviewer.key() });
});
afterAll(async () => store?.close());

describe.skipIf(databaseUrl === null)('agent GitHub Apps in Postgres', () => {
  const found = () => apps.find(Reviewer.key());

  it('keeps one App per profile, replacing it whole', async () => {
    const first = await found();

    await apps.save({ ...app, ...Reviewer.key(), installationId: '43' });

    const listed = await apps.listFor({
      workspaceId: foundingWorkspaceId,
      agentProfileIds: [agentProfileId],
    });
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      installationId: '43',
      createdAt: first?.createdAt,
    });
  });

  it('removes the App once', async () => {
    await expect(apps.remove(Reviewer.key())).resolves.toBe(true);
    await expect(apps.remove(Reviewer.key())).resolves.toBe(false);
  });
});

describe.skipIf(databaseUrl === null)('broken agent GitHub Apps', () => {
  const found = () => apps.find(Reviewer.key());
  const broken = (updatedAt = new Date(0), reason = 'refused') =>
    apps.markBroken({ ...Reviewer.key(), updatedAt, reason });

  it('marks the saved App broken, and saving again clears it', async () => {
    await broken((await found())?.updatedAt);
    await expect(found()).resolves.toMatchObject({
      brokenReason: 'refused',
      brokenAt: expect.any(Date),
    });

    await apps.save({ ...app, ...Reviewer.key() });

    await expect(found()).resolves.toMatchObject({
      brokenReason: null,
      brokenAt: null,
    });
  });

  it('keeps when the App first broke when it is marked again', async () => {
    const updatedAt = (await found())?.updatedAt;
    await broken(updatedAt);
    const first = await found();
    await setTimeout(5);

    await broken(updatedAt, 'refused again');

    await expect(found()).resolves.toMatchObject({
      brokenAt: first?.brokenAt,
      brokenReason: 'refused again',
    });
  });

  it('does not mark a replacement broken for its predecessor', async () => {
    await broken();

    await expect(found()).resolves.toMatchObject({ brokenAt: null });
  });
});
