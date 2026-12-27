import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from '#support/layout/tap-targets.ts';
import { ShellParts } from '#support/shell/shell-parts.ts';
import { WorkspaceSettingsPages } from '#support/workspaces/workspace-settings-pages.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const general = '/settings/workspace';
const members = '/settings/workspace/members';
const created = '/settings/workspace/new';

let missionControl = '';
let pages: WorkspaceSettingsPages;

test.beforeEach(async ({ page }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  pages = new WorkspaceSettingsPages({ page, missionControl });
  await pages.signIn('two-workspaces');
});

test('an owner renames the workspace', async ({ page }) => {
  await pages.open(general);

  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Analytical Engines');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(
    page.getByRole('heading', { name: 'Analytical Engines' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Workspace, Analytical Engines' }),
  ).toBeVisible();
});

test('deleting asks for a passkey when the sign-in is old, then lands in the next workspace', async ({
  page,
  context,
}) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await pages.open('/settings/security');
  await page.getByLabel('Add a passkey').fill('Desk');
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(
    page.getByRole('list', { name: 'Your passkeys' }).getByText('Desk'),
  ).toBeVisible();
  await page.request.post(`${missionControl}/api/auth/__stub/age-session`);
  await pages.open(general);

  await page.getByRole('button', { name: 'Delete workspace' }).click();
  await pages.confirm('Delete');
  await page.getByRole('button', { name: 'Confirm with a passkey' }).click();

  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
});

test('deleting the only workspace leaves New workspace in the menu', async ({
  page,
}) => {
  await pages.choose('one-workspace');
  await pages.open(general);

  await page.getByRole('button', { name: 'Delete workspace' }).click();
  await pages.confirm('Delete');

  await expect(page).toHaveURL('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New workspace' }).click();
  await expect(page).toHaveURL(created);
});

test('the menu’s New workspace creates one and switches to it', async ({
  page,
}) => {
  await pages.open('/');

  await ShellParts.workspace(page).click();
  await page.getByRole('menuitem', { name: 'New workspace' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Night Shift');
  await page.getByRole('button', { name: 'Create' }).click();

  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('button', { name: 'Workspace, Night Shift' }),
  ).toBeVisible();
});

test('a workspace that can’t be switched to is made once', async ({ page }) => {
  await pages.choose('switch-refused');
  await pages.open(created);
  let made = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().endsWith('/api/workspaces')
    ) {
      made += 1;
    }
  });

  await page.getByRole('textbox', { name: 'Name' }).fill('Night Shift');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Created, but couldn’t switch to it',
  );
  await page.getByRole('button', { name: 'Switch' }).click();

  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(created);
  expect(made).toBe(1);
});

test('an owner changes a role and removes a member', async ({ page }) => {
  await pages.open(members);
  await expect(pages.member('Grace Hopper')).toContainText('Member');

  await pages.openActions('Grace Hopper');
  await page.getByRole('menuitemradio', { name: 'Owner' }).click();
  await expect(pages.member('Grace Hopper')).toContainText('Owner');

  await pages.openActions('Grace Hopper');
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await pages.confirm('Remove member');
  await expect(pages.member('Grace Hopper')).toHaveCount(0);
  await expect(pages.member('Ada Lovelace')).toHaveCount(1);
});

test('the last owner is told so on their own row', async ({ page }) => {
  await pages.open(members);
  const own = pages.member('Ada Lovelace');

  await own.getByRole('button', { name: /^Leave / }).click();
  await pages.confirm('Leave workspace');

  await expect(own.getByRole('alert')).toHaveText('The last owner can’t leave');
  await pages.openActions('Ada Lovelace');
  await page.getByRole('menuitemradio', { name: 'Member' }).click();
  await expect(own.getByRole('alert')).toHaveText(
    'The last owner can’t be demoted',
  );
});

test('a member who leaves lands in their other workspace', async ({ page }) => {
  await pages.choose('co-owned');
  await pages.open(members);

  await pages
    .member('Ada Lovelace')
    .getByRole('button', { name: /^Leave / })
    .click();
  await pages.confirm('Leave workspace');

  await expect(page).toHaveURL('/');
  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
});

test('a change the person may no longer make says so and reloads the controls', async ({
  page,
}) => {
  await pages.open(members);
  await pages.openActions('Grace Hopper');
  await pages.choose('member');

  await page.getByRole('menuitemradio', { name: 'Owner' }).click();

  await expect(pages.member('Grace Hopper').getByRole('alert')).toHaveText(
    'You can’t do that',
  );
  await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(
    0,
  );
});

test('renaming after a demotion says so and takes Rename away', async ({
  page,
}) => {
  await pages.open(general);
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Analytical Engines');
  await pages.choose('member');

  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('button', { name: 'Rename' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveText('You can’t do that');
  await expect(
    page.getByRole('heading', { name: 'Good Ground Collective' }),
  ).toBeVisible();
});

test('deleting after a demotion says so and takes Delete away', async ({
  page,
}) => {
  await pages.open(general);
  await page.getByRole('button', { name: 'Delete workspace' }).click();
  await pages.choose('member');

  await pages.confirm('Delete');

  await expect(
    page.getByRole('button', { name: 'Delete workspace' }),
  ).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveText('You can’t do that');
  await expect(page).toHaveURL(general);
});

test('a member sees the pages without the controls', async ({ page }) => {
  await pages.choose('member');
  await pages.open(general);
  await expect(
    page.getByRole('heading', { name: 'Good Ground Collective' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename' })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Delete workspace' }),
  ).toHaveCount(0);

  await pages.open(members);
  await expect(pages.member('Grace Hopper')).toContainText('Owner');
  await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: /^Leave / })).toHaveCount(1);
});

test('with no active workspace both pages say only that', async ({ page }) => {
  await pages.choose('no-active-workspace');

  for (const path of [general, members]) {
    await pages.open(path);
    await expect(page.getByRole('status')).toHaveText('No active workspace');
  }
});

test('on a phone the controls are tall enough and nothing scrolls sideways', async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await pages.open(general);
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Rename' }),
  );
  const remove = page.getByRole('button', { name: 'Delete workspace' });
  await TapTargets.expectTallEnough(remove);
  const card = await page.getByRole('region', { name: 'Name' }).boundingBox();
  const button = await remove.boundingBox();
  expect((button?.x ?? 0) + (button?.width ?? 0)).toBeCloseTo(
    (card?.x ?? 0) + (card?.width ?? 0),
    0,
  );
  expect(button?.y).toBeGreaterThan((card?.y ?? 0) + (card?.height ?? 0));
  expect(await ShellParts.scrollsSideways(page)).toBe(false);

  await pages.open(members);
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Actions for Grace Hopper' }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: /^Leave / }),
  );
  expect(await ShellParts.scrollsSideways(page)).toBe(false);
});
