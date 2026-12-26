import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const profileId = 'a0000000-0000-4000-8000-000000000001';

let missionControl = '';

class Stub {
  static async post(page: Page, path: string): Promise<void> {
    await page.request.post(`${missionControl}${path}`);
  }

  static async signIn(
    page: Page,
    props: { github: 'linked' | 'authorize' },
  ): Promise<void> {
    await Stub.post(page, '/api/auth/__stub/reset');
    await Stub.post(page, '/api/auth/__stub/sign-in');
    await Stub.post(
      page,
      `/integrations/github/__stub/scenario?name=${props.github}`,
    );
    await Stub.post(page, '/integrations/github/__stub/feed?name=populated');
  }

  /** Acts as `owner` or `member` in the one workspace, then opens `path` hydrated. */
  static async open(
    page: Page,
    role: 'owner' | 'member',
    path: string,
  ): Promise<void> {
    await Stub.post(
      page,
      `/api/workspaces/__stub/scenario?name=${role === 'owner' ? 'one-workspace' : 'member'}`,
    );
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
}

/** One tracker's part of the panel that lists what Dash follows. */
class FollowPanel {
  static githubAccount(panel: Locator, account: string): Locator {
    return panel
      .getByRole('list', { name: 'GitHub connections to follow from' })
      .getByRole('listitem')
      .filter({ has: panel.page().getByText(account, { exact: true }) });
  }

  static jira(panel: Locator): Locator {
    return panel.getByRole('group', { name: 'Jira', exact: true });
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test('GitHub connections are listed to a member without their buttons', async ({
  page,
}) => {
  await Stub.signIn(page, { github: 'linked' });
  const installs = page.getByRole('list', { name: 'GitHub installs' });
  const controls = [
    page.getByRole('link', { name: 'Add another account' }),
    page.getByRole('link', { name: 'Manage on GitHub' }).first(),
    page.getByRole('button', { name: 'Add token' }),
    page.getByRole('button', { name: 'Save token' }),
  ];

  await Stub.open(page, 'owner', '/settings/github');
  for (const control of controls) await expect(control).toBeVisible();

  await Stub.open(page, 'member', '/settings/github');
  await expect(installs).toContainText('ada');
  for (const control of controls) await expect(control).toHaveCount(0);
});

test('a member who has linked no GitHub account can still link theirs', async ({
  page,
}) => {
  await Stub.signIn(page, { github: 'authorize' });

  await Stub.open(page, 'member', '/settings/github');
  await expect(
    page.getByRole('link', { name: 'Connect GitHub' }),
  ).toBeVisible();

  await Stub.open(page, 'member', '/setup/github');
  await expect(
    page.getByRole('link', { name: 'Connect GitHub' }),
  ).toBeVisible();
});

test('the GitHub setup step offers a member no installs', async ({ page }) => {
  await Stub.signIn(page, { github: 'linked' });
  const add = page.getByRole('link', { name: /Add another account/u });

  await Stub.open(page, 'owner', '/setup/github');
  await expect(add).toBeVisible();

  await Stub.open(page, 'member', '/setup/github');
  await expect(page.getByText('night-shift').first()).toBeVisible();
  await expect(add).toHaveCount(0);
});

test('Jira sites are listed to a member without adding or removing', async ({
  page,
}) => {
  await Stub.signIn(page, { github: 'linked' });
  const sites = page.getByRole('region', { name: 'Jira sites' });
  const add = sites.getByRole('button', { name: 'Add site' });
  const remove = sites.getByRole('button', { name: /^Remove site/u });

  await Stub.open(page, 'owner', '/settings/jira');
  await sites.getByLabel('Site', { exact: true }).fill('example-synthetic');
  await sites.getByLabel('Atlassian email').fill('dev@example.com');
  await sites.getByLabel('API token').fill('synthetic-token-abcd');
  await add.click();
  await expect(remove).toBeVisible();

  await Stub.open(page, 'member', '/settings/jira');
  await expect(sites).toContainText('example-synthetic');
  await expect(add).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('what Dash follows is shown to a member, with nothing to change it', async ({
  page,
}) => {
  await Stub.signIn(page, { github: 'linked' });
  await Stub.post(page, '/objectives/__stub/scenario?name=populated');
  await page.request.post(`${missionControl}/api/jira/sites`, {
    data: {
      site: 'example-synthetic',
      email: 'dev@example.com',
      token: 'synthetic-token-abcd',
    },
  });

  await Stub.open(page, 'owner', '/objectives');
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

  await Stub.open(page, 'member', '/objectives');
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
  await Stub.signIn(page, { github: 'linked' });
  await Stub.post(page, '/objectives/__stub/scenario?name=populated');
  const unreadable = 'Dash can’t read this account’s Projects';

  await Stub.open(page, 'owner', '/objectives');
  await page.getByRole('button', { name: 'Track new' }).click();
  const owner = FollowPanel.githubAccount(
    page.getByRole('dialog', { name: 'What to follow' }),
    'ada',
  );
  await owner.locator('summary').click();
  await expect(
    owner.getByRole('link', { name: /Add a Projects token/u }),
  ).toBeVisible();

  await Stub.open(page, 'member', '/objectives');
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
  await Stub.signIn(page, { github: 'linked' });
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

  await Stub.open(page, 'owner', '/settings/github');
  await expect(expiry).toContainText('create a new token');
  await expect(replace).toContainText('Replace with a classic token');

  await Stub.open(page, 'member', '/settings/github');
  await expect(expiry).toHaveText('This token expires in 9 days.');
  await expect(replace).toHaveText(
    'Checks can’t be read with this token. This token can’t post reviews either.',
  );
});

test('status mapping is read-only for a member', async ({ page }) => {
  await Stub.signIn(page, { github: 'linked' });
  await Stub.post(page, '/objectives/__stub/scenario?name=populated');
  const project = page.getByRole('region', { name: 'Public launch' });
  const review = project.getByRole('listitem').filter({ hasText: 'In Review' });
  const reset = project.getByRole('button', { name: /Reset to default/u });

  await Stub.open(page, 'owner', '/settings/status-mapping');
  await review.getByRole('combobox').selectOption('done');
  await expect(reset).toBeVisible();

  await Stub.open(page, 'member', '/settings/status-mapping');
  await expect(review).toContainText('Done');
  await expect(project.getByRole('combobox')).toHaveCount(0);
  await expect(reset).toHaveCount(0);
});

test('review bots are listed to a member without adding or removing', async ({
  page,
}) => {
  await Stub.signIn(page, { github: 'linked' });
  const add = page.getByRole('button', { name: 'Add review bot' });
  const remove = page.getByRole('button', { name: /^Remove/u });
  const bots = page.getByRole('list', { name: 'Review bots of night-shift' });

  await Stub.open(page, 'owner', '/settings/review-bots');
  await expect(add.first()).toBeVisible();
  await expect(remove.first()).toBeVisible();

  await Stub.open(page, 'member', '/settings/review-bots');
  await expect(bots).toContainText('acme-review-bot');
  await expect(add).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('ticket links are listed to a member without adding or removing', async ({
  page,
}) => {
  await Stub.signIn(page, { github: 'linked' });
  const connection = page.getByRole('region', { name: 'night-shift' });
  const add = page.getByRole('button', { name: 'Add ticket link' });
  const remove = page.getByRole('button', { name: /^Remove/u });

  await Stub.open(page, 'owner', '/settings/ticket-links');
  await connection.getByLabel('Ticket prefix').fill('ABC-');
  await connection
    .getByLabel('Ticket address')
    .fill('https://tickets.example.com/ABC-<num>');
  await connection.getByRole('button', { name: 'Add ticket link' }).click();
  await expect(remove).toBeVisible();

  await Stub.open(page, 'member', '/settings/ticket-links');
  await expect(
    page.getByRole('list', { name: 'Ticket links of night-shift' }),
  ).toContainText('ABC-');
  await expect(add).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test('only an owner may disconnect an agent’s GitHub App', async ({ page }) => {
  await Stub.signIn(page, { github: 'linked' });
  await page.request.post(`${missionControl}/api/agent-profiles`, {
    data: { name: 'Night shift' },
  });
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
  const identity = page.getByRole('region', { name: 'Identity' });
  const replace = identity.getByRole('button', { name: 'Replace' });
  const disconnect = identity.getByRole('button', { name: 'Disconnect' });

  await Stub.open(page, 'owner', `/settings/agents/${profileId}`);
  await expect(replace).toBeVisible();
  await expect(disconnect).toBeVisible();

  await Stub.open(page, 'member', `/settings/agents/${profileId}`);
  await expect(identity).toContainText('night-shift');
  await expect(replace).toHaveCount(0);
  await expect(disconnect).toHaveCount(0);
});
