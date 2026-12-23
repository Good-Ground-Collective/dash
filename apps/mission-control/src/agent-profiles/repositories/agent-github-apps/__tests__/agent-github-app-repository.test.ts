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

const app = {
  appId: '1234',
  slug: 'acme-agent',
  installationId: '42',
  sealedPrivateKey: 'v1.sealed',
  botLogin: 'acme-agent[bot]',
  checkedAt: new Date('2030-01-01T00:00:00Z'),
};

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('agent GitHub Apps in Postgres', () => {
  let store: AgentProfilesDatabase | undefined;
  let apps: DrizzleAgentGithubAppRepository;
  let agentProfileId: string;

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
    await apps.save({ ...app, agentProfileId });
  });
  afterAll(async () => store?.close());

  const found = () => apps.find({ agentProfileId });
  const broken = (updatedAt = new Date(0)) =>
    apps.markBroken({ agentProfileId, updatedAt, reason: 'refused' });

  it('keeps one App per profile, replacing it whole', async () => {
    const first = await found();

    await apps.save({ ...app, agentProfileId, installationId: '43' });

    const listed = await apps.listFor({ agentProfileIds: [agentProfileId] });
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      installationId: '43',
      createdAt: first?.createdAt,
    });
  });

  it('marks the saved App broken, and saving again clears it', async () => {
    await broken((await found())?.updatedAt);
    await expect(found()).resolves.toMatchObject({
      brokenReason: 'refused',
      brokenAt: expect.any(Date),
    });

    await apps.save({ ...app, agentProfileId });

    await expect(found()).resolves.toMatchObject({
      brokenReason: null,
      brokenAt: null,
    });
  });

  it('does not mark a replacement broken for its predecessor', async () => {
    await broken();

    await expect(found()).resolves.toMatchObject({ brokenAt: null });
  });

  it('removes the App once', async () => {
    await expect(apps.remove({ agentProfileId })).resolves.toBe(true);
    await expect(apps.remove({ agentProfileId })).resolves.toBe(false);
  });
});
