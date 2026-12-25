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
    for (const { shot, address } of [
      { shot: 'artifacts', address: '/artifacts' },
      {
        shot: 'artifact',
        address: '/artifacts/d0000000-0000-4000-8000-000000000001',
      },
    ]) {
      test(`the ${shot} page stays put and says only that there is no active workspace, ${mode} ${name}`, async ({
        page,
      }, testInfo) => {
        await ShellParts.signIn({ page, missionControl });
        for (const stub of [
          '/api/workspaces/__stub/scenario?name=no-active-workspace',
          '/api/artifacts/__stub/library?name=no-active-workspace',
        ]) {
          await page.request.post(`${missionControl}${stub}`);
        }
        await page.request.post(
          `${missionControl}/api/auth/appearance/update`,
          { data: { theme: 'characters', mode } },
        );
        await page.setViewportSize(viewport);
        await page.goto(address);
        await expect(page.locator('html')).toHaveAttribute('data-mode', mode);

        const notice = page
          .getByRole('status')
          .filter({ hasText: 'No active workspace' });
        await expect(notice).toHaveText('No active workspace');
        expect(new URL(page.url()).pathname).toBe(address);
        await ScreenShot.attachWindow({
          page,
          name: `${shot}-no-active-workspace-${name}-${mode}.png`,
          testInfo,
        });
      });
    }
  }
}
