import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from '#support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const path = '/settings/workspace/invites';

let missionControl = '';

test.beforeEach(async ({ page, context }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

class InvitesPanel {
  /** Waits for the page to hydrate before the click, which is lost if it lands first. */
  static async createMemberLink(page: Page): Promise<void> {
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Invite', exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Member' })).toBeChecked();
    await page.getByRole('button', { name: 'Create link' }).click();
  }
}

test('an invite is created, its link copied once, then revoked', async ({
  page,
  baseURL,
}) => {
  await page.goto('/settings/profile');
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Invites' })
    .click();
  await expect(page.getByText('No invites')).toBeVisible();

  await InvitesPanel.createMemberLink(page);
  const link = page.getByRole('textbox', { name: 'Invite link' });
  const expected = `${baseURL}/invite#stub-invite-created-1`;
  await expect(link).toHaveValue(expected);
  await page.keyboard.press('Escape');
  await expect(link).toBeVisible();
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    expected,
  );
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(link).toBeHidden();

  const rows = page.getByRole('list', { name: 'Invites' });
  await expect(rows.getByRole('listitem')).toHaveText([
    /Member\s*Expires in 6 days\s*Revoke/u,
  ]);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(rows).toBeVisible();
  await expect(page.getByText('stub-invite-created-1')).toHaveCount(0);

  await rows.getByRole('button', { name: /^Revoke Member invite 1/u }).click();
  await page.getByRole('button', { name: 'Revoke invite' }).click();
  await expect(page.getByText('No invites')).toBeVisible();
});

test('losing the permission after loading shows the not-allowed state', async ({
  page,
}) => {
  await page.goto(path);
  await InvitesPanel.createMemberLink(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.request.post(
    `${missionControl}/api/workspaces/__stub/scenario?name=member`,
  );

  await page.getByRole('button', { name: /^Revoke Member invite 1/u }).click();
  await page.getByRole('button', { name: 'Revoke invite' }).click();

  await expect(page.getByText('You can’t manage invites')).toBeVisible();
});

test('a member without invites:manage sees neither the entry nor the list', async ({
  page,
}) => {
  await page.request.post(
    `${missionControl}/api/workspaces/__stub/scenario?name=member`,
  );
  await page.goto('/settings/profile');
  const nav = page.getByRole('navigation', { name: 'Settings sections' });
  await expect(nav.getByRole('link', { name: 'Profile' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Invites' })).toHaveCount(0);
  await expect(nav.getByText('Workspace', { exact: true })).toHaveCount(0);

  await page.goto(path);
  await expect(page.getByText('You can’t manage invites')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Invite', exact: true }),
  ).toHaveCount(0);
});

test('with no active workspace the page says only that', async ({ page }) => {
  await page.request.post(
    `${missionControl}/api/workspaces/__stub/scenario?name=no-active-workspace`,
  );
  await page.goto(path);

  await expect(page.getByRole('status')).toHaveText('No active workspace');
});

test('at 390 px Invite and Revoke are 44 px tall', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(path);
  await InvitesPanel.createMemberLink(page);
  await page.getByRole('button', { name: 'Done' }).click();

  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: 'Invite', exact: true }),
  );
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: /^Revoke / }),
  );
});
