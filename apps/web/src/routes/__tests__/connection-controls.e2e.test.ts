import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { ConnectionControlsVisitor } from '#support/connections/connection-controls-visitor.ts';
import { FollowPanel } from '#support/follows/follow-panel.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const profileId = 'a0000000-0000-4000-8000-000000000001';

let missionControl = '';
let visitor: ConnectionControlsVisitor;

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  visitor = new ConnectionControlsVisitor({ missionControl });
});

test('GitHub connections are listed to a member without their buttons', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  const installs = page.getByRole('list', { name: 'GitHub installs' });
  const controls = [
    page.getByRole('link', { name: 'Add another account' }),
    page.getByRole('link', { name: 'Manage on GitHub' }).first(),
    page.getByRole('button', { name: 'Add token' }),
    page.getByRole('button', { name: 'Save token' }),
  ];

  await visitor.open(page, 'owner', '/settings/integrations/github');
  for (const control of controls) await expect(control).toBeVisible();

  await visitor.open(page, 'member', '/settings/integrations/github');
  await expect(installs).toContainText('ada');
  for (const control of controls) await expect(control).toHaveCount(0);
});

test('a member who has linked no GitHub account can still link theirs', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'authorize' });

  await visitor.open(page, 'member', '/settings/integrations/github');
  await expect(
    page.getByRole('link', { name: 'Connect GitHub' }),
  ).toBeVisible();

  await visitor.open(page, 'member', '/setup/github');
  await expect(
    page.getByRole('link', { name: 'Connect GitHub' }),
  ).toBeVisible();
});

test('a failed read of a member’s GitHub accounts shows as an error, not as unlinked', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'authorize' });
  await page.route('**/integrations/github/accounts?*', (route) =>
    route.fulfill({
      status: 500,
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
      },
      json: { code: 'UNAVAILABLE' },
    }),
  );

  await visitor.open(page, 'member', '/settings/integrations/github');

  await expect(page.getByRole('alert')).toContainText(
    'Dash couldn’t load your GitHub accounts.',
  );
  await expect(page.getByRole('link', { name: 'Connect GitHub' })).toHaveCount(
    0,
  );
});

test('the GitHub setup step offers a member no installs', async ({ page }) => {
  await visitor.signIn(page, { github: 'linked' });
  const add = page.getByRole('link', { name: /Add another account/u });

  await visitor.open(page, 'owner', '/setup/github');
  await expect(add).toBeVisible();

  await visitor.open(page, 'member', '/setup/github');
  await expect(page.getByText('night-shift').first()).toBeVisible();
  await expect(add).toHaveCount(0);
});

test('Jira sites are listed to a member without adding or removing', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  const sites = page.getByRole('region', { name: 'Sites', exact: true });
  const add = sites.getByRole('button', { name: 'Add site' });
  const remove = sites.getByRole('button', { name: /^Remove site/u });

  await visitor.open(page, 'owner', '/settings/integrations/jira');
  await sites.getByLabel('Site', { exact: true }).fill('example-synthetic');
  await sites.getByLabel('Atlassian email').fill('dev@example.com');
  await sites.getByLabel('API token').fill('synthetic-token-abcd');
  await add.click();
  await expect(remove).toBeVisible();

  await visitor.open(page, 'member', '/settings/integrations/jira');
  await expect(sites).toContainText('example-synthetic');
  await expect(add).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('what Dash follows is shown to a member, with nothing to change it', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  await visitor.post(page, '/objectives/__stub/scenario?name=populated');
  await page.request.post(`${missionControl}/api/jira/sites`, {
    data: {
      site: 'example-synthetic',
      email: 'dev@example.com',
      token: 'synthetic-token-abcd',
    },
  });

  await visitor.open(page, 'owner', '/objectives');
  await page.getByRole('button', { name: 'Track new' }).click();
  const choosing = page.getByRole('dialog', { name: 'What to follow' });
  const ownerGithub = FollowPanel.githubAccount(choosing, 'night-shift');
  const ownerJira = FollowPanel.jira(choosing);

  await ownerGithub.locator('summary').click();
  await ownerGithub
    .getByRole('button', { name: 'Follow Synthetic Project 1', exact: true })
    .click();
  await expect(
    ownerGithub
      .getByRole('list', { name: 'Followed on night-shift' })
      .getByRole('button', { name: /^Unfollow/u }),
  ).toBeVisible();
  await expect(
    ownerGithub.getByRole('button', {
      name: 'Follow Synthetic Project 2',
      exact: true,
    }),
  ).toBeVisible();

  await ownerJira.locator('summary').click();
  await ownerJira.getByRole('searchbox').fill('onboarding');
  await ownerJira.getByRole('button', { name: 'Follow NOVA-1' }).click();
  await expect(
    ownerJira
      .getByRole('list', { name: /^Followed on/u })
      .getByRole('button', { name: 'Unfollow NOVA-1' }),
  ).toBeVisible();
  await expect(
    ownerJira.getByRole('button', { name: 'Follow ACME-3' }),
  ).toBeVisible();

  await visitor.open(page, 'member', '/objectives');
  await page.getByRole('button', { name: 'Followed', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Followed' });
  const github = FollowPanel.githubAccount(panel, 'night-shift');
  const jira = FollowPanel.jira(panel);
  await github.locator('summary').click();
  await jira.locator('summary').click();

  await expect(
    github.getByRole('list', { name: 'Followed on night-shift' }),
  ).toContainText('Synthetic Project 1');
  await expect(jira.getByRole('list', { name: /^Followed on/u })).toContainText(
    'NOVA-1',
  );
  await expect(panel.getByRole('button', { name: /follow/iu })).toHaveCount(0);
  await expect(panel.getByRole('searchbox')).toHaveCount(0);
});

test('a member is not sent to add a Projects token from the follow panel', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  await visitor.post(page, '/objectives/__stub/scenario?name=populated');
  const unreadable = 'Dash can’t read this account’s Projects';

  await visitor.open(page, 'owner', '/objectives');
  await page.getByRole('button', { name: 'Track new' }).click();
  const owner = FollowPanel.githubAccount(
    page.getByRole('dialog', { name: 'What to follow' }),
    'ada',
  );
  await owner.locator('summary').click();
  await expect(
    owner.getByRole('link', { name: /Add a Projects token/u }),
  ).toBeVisible();

  await visitor.open(page, 'member', '/objectives');
  await page.getByRole('button', { name: 'Followed', exact: true }).click();
  const member = FollowPanel.githubAccount(
    page.getByRole('dialog', { name: 'Followed' }),
    'ada',
  );
  await member.locator('summary').click();
  await expect(member.getByRole('status')).toHaveText(unreadable);
  await expect(member.getByRole('link')).toHaveCount(0);
});

test('a member reads a guest token’s state without being told to replace it', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  const added = await page.request.post(`${missionControl}/api/github/guests`, {
    data: {
      organization: 'acme-legacy',
      token: 'github_pat_legacy_soon_0001',
    },
  });
  expect(added.status()).toBe(201);
  const guest = page
    .getByRole('list', { name: 'Guest organizations' })
    .getByRole('listitem');
  const expiry = guest.locator('[data-expiry]');
  const replace = guest.locator('[data-replace-token]');

  await visitor.open(page, 'owner', '/settings/integrations/github');
  await expect(expiry).toContainText('create a new token');
  await expect(replace).toContainText('Replace with a classic token');

  await visitor.open(page, 'member', '/settings/integrations/github');
  await expect(expiry).toHaveText('This token expires in 9 days.');
  await expect(replace).toHaveText(
    'Checks can’t be read with this token. This token can’t post reviews either.',
  );
});

test('status mapping is read-only for a member', async ({ page }) => {
  await visitor.signIn(page, { github: 'linked' });
  await visitor.post(page, '/objectives/__stub/scenario?name=populated');
  const project = page.getByRole('region', { name: 'Public launch' });
  const review = project.getByRole('listitem').filter({ hasText: 'In Review' });
  const reset = project.getByRole('button', { name: /Reset to default/u });

  await visitor.open(page, 'owner', '/settings/status-mapping');
  await review.getByRole('combobox').selectOption('done');
  await expect(reset).toBeVisible();

  await visitor.open(page, 'member', '/settings/status-mapping');
  await expect(review).toContainText('Done');
  await expect(project.getByRole('combobox')).toHaveCount(0);
  await expect(reset).toHaveCount(0);
});

test('review bots are listed to a member without adding or removing', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  const add = page.getByRole('button', { name: 'Add review bot' });
  const remove = page.getByRole('button', { name: /^Remove/u });
  const bots = page.getByRole('list', { name: 'Review bots of night-shift' });

  await visitor.open(page, 'owner', '/settings/review-bots');
  await expect(add.first()).toBeVisible();
  await expect(remove.first()).toBeVisible();

  await visitor.open(page, 'member', '/settings/review-bots');
  await expect(bots).toContainText('acme-review-bot');
  await expect(add).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('ticket links are listed to a member without adding or removing', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  const connection = page.getByRole('region', { name: 'night-shift' });
  const add = page.getByRole('button', { name: 'Add ticket link' });
  const remove = page.getByRole('button', { name: /^Remove/u });

  await visitor.open(page, 'owner', '/settings/ticket-links');
  await connection.getByLabel('Ticket prefix').fill('ABC-');
  await connection
    .getByLabel('Ticket address')
    .fill('https://tickets.example.com/ABC-<num>');
  await connection.getByRole('button', { name: 'Add ticket link' }).click();
  await expect(remove).toBeVisible();

  await visitor.open(page, 'member', '/settings/ticket-links');
  await expect(
    page.getByRole('list', { name: 'Ticket links of night-shift' }),
  ).toContainText('ABC-');
  await expect(add).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('only an owner may connect or disconnect an agent’s GitHub App', async ({
  page,
}) => {
  await visitor.signIn(page, { github: 'linked' });
  await page.request.post(`${missionControl}/api/agent-profiles`, {
    data: { name: 'Night shift' },
  });
  const identity = page.getByRole('region', { name: 'Identity' });
  const connect = identity.getByRole('button', {
    name: 'Connect',
    exact: true,
  });

  await visitor.open(page, 'owner', `/settings/agents/${profileId}`);
  await expect(connect).toBeVisible();

  await visitor.open(page, 'member', `/settings/agents/${profileId}`);
  await expect(identity).toContainText('Not connected');
  await expect(connect).toHaveCount(0);

  const connected = await page.request.put(
    `${missionControl}/api/agent-profiles/${profileId}/github-app`,
    {
      data: {
        appId: '1234',
        slug: 'night-shift',
        installationId: '5678',
        privateKey: [
          '-----BEGIN FAKE KEY-----',
          'synthetic-not-a-key',
          '-----END FAKE KEY-----',
        ].join('\n'),
      },
    },
  );
  expect(connected.status()).toBe(200);
  const replace = identity.getByRole('button', { name: 'Replace' });
  const disconnect = identity.getByRole('button', { name: 'Disconnect' });

  await visitor.open(page, 'owner', `/settings/agents/${profileId}`);
  await expect(replace).toBeVisible();
  await expect(disconnect).toBeVisible();

  await visitor.open(page, 'member', `/settings/agents/${profileId}`);
  await expect(identity).toContainText('night-shift');
  await expect(replace).toHaveCount(0);
  await expect(disconnect).toHaveCount(0);
});
