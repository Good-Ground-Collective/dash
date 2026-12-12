import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { stubNow } from './support/benches/bench-tooling-stub.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The bench page's list of sessions running an older dash-heartbeats. */
class OutdatedSessions {
  static section(): Locator {
    return page.getByRole('region', { name: 'Sessions on older plugins' });
  }

  static async open(benchId: string): Promise<void> {
    await page.goto(`/benches/${benchId}`);
    await briefing.listening();
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  await context.clock.setFixedTime(stubNow);
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the bench page lists each session on an older plugin with how to update it, under the versions', async () => {
  await OutdatedSessions.open('studio-mac');

  const section = OutdatedSessions.section();
  await expect(section.getByRole('listitem')).toHaveCount(2);
  const widgets = section.locator('li[data-session$="/old-widgets"]');
  await expect(widgets).toContainText('seth-laptop');
  await expect(widgets).toContainText('acme/widgets');
  await expect(widgets).toContainText('Running 0.9.0, installed 1.0.0');
  await expect(widgets).toContainText('5 minutes ago');
  await expect(widgets).toContainText(
    'Type /reload-plugins in the session, or restart it',
  );
  const scratch = section.locator('li[data-session$="/old-scratch"]');
  await expect(scratch).toContainText('/Users/seth/scratch');
  await expect(scratch).toContainText(
    'Type /reload-plugins in the session, or restart it',
  );
  const tooling = page.getByRole('region', { name: 'Daemon and plugins' });
  const above = await tooling.boundingBox();
  const below = await section.boundingBox();
  expect(above!.y).toBeLessThan(below!.y);
});

test('Dash offers no way to reload or restart a session from the list', async () => {
  await OutdatedSessions.open('studio-mac');

  await expect(OutdatedSessions.section().getByRole('button')).toHaveCount(0);
});

test('a bench with no session on an older plugin has no such section', async () => {
  await OutdatedSessions.open('linux-box');

  await expect(OutdatedSessions.section()).toHaveCount(0);
});

const sizes = [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
] as const;

test('screenshots: sessions on older plugins', async () => {
  const testInfo = test.info();
  test.setTimeout(90_000);

  for (const mode of ['light', 'dark'] as const) {
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: { theme: 'characters', mode },
    });
    for (const { name, size } of sizes) {
      await page.setViewportSize(size);
      await OutdatedSessions.open('studio-mac');
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await expect(OutdatedSessions.section()).toBeVisible();
      await ScreenShot.attach({
        page,
        name: `bench-${name}-${mode}`,
        testInfo,
      });
      await ScreenShot.attachPart({
        part: OutdatedSessions.section(),
        name: `sessions-${name}-${mode}`,
        testInfo,
      });
    }
  }
});
