import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';
import { ShellParts } from './support/shell/shell-parts.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(desktop);
});

for (const mode of ['light', 'dark']) {
  for (const { name, viewport } of [
    { name: 'desktop', viewport: desktop },
    { name: '390', viewport: phone },
  ]) {
    test(`the Agents page says only that there is no active workspace, ${mode} ${name}`, async ({
      page,
    }, testInfo) => {
      await ShellParts.signIn({ page, missionControl });
      for (const stub of [
        '/api/workspaces/__stub/scenario?name=no-active-workspace',
        '/api/agents/__stub/scenario?name=no-active-workspace',
      ]) {
        await page.request.post(`${missionControl}${stub}`);
      }
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme: 'characters', mode },
      });
      await page.setViewportSize(viewport);
      await page.goto('/agents');
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);

      const notice = page
        .getByRole('status')
        .filter({ hasText: 'No active workspace' });
      await expect(notice).toHaveText('No active workspace');
      await ScreenShot.attachWindow({
        page,
        name: `agents-no-active-workspace-${name}-${mode}.png`,
        testInfo,
      });
    });
  }
}

test('the Agents page still says a failed read did not load', async ({
  page,
}) => {
  await ShellParts.signIn({ page, missionControl });
  await page.request.post(
    `${missionControl}/api/agents/__stub/scenario?name=unreadable`,
  );
  await page.goto('/agents');

  const notice = page.getByRole('status').filter({ hasText: 'didn’t load' });
  await expect(notice).toContainText('Agent sessions didn’t load');
  await expect(notice).toContainText(
    'Mission Control didn’t send them. Reload to try again',
  );
  await expect(page.getByText('No active workspace')).toHaveCount(0);
});
