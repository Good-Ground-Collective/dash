import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The bench page's Containers row, and the stub's control over what a bench reports for it. */
class BenchContainers {
  static async report(
    benchId: string,
    name: 'ready' | 'ready-unnamed' | 'blocked' | 'blocked-long' | 'unreported',
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/benches/__stub/containers?benchId=${benchId}&name=${name}`,
    );
  }

  static row(): Locator {
    return page
      .getByRole('region', { name: 'System' })
      .locator('dl > div', { hasText: 'Containers' });
  }

  static async open(benchId: string): Promise<void> {
    await page.goto(`/benches/${benchId}`);
    await briefing.listening();
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the bench page’s Containers row follows what the bench reports', async () => {
  await BenchContainers.open('studio-mac');
  const row = BenchContainers.row();
  await expect(page.getByRole('region', { name: 'System' })).toContainText(
    'Daemon',
  );
  await expect(row).toHaveCount(0);

  await BenchContainers.report('studio-mac', 'ready');
  await expect(row.getByRole('definition')).toHaveText('OrbStack 28.5.2');

  await BenchContainers.report('studio-mac', 'ready-unnamed');
  await expect(row.getByRole('definition')).toHaveText('Ready');

  await BenchContainers.report('studio-mac', 'blocked');
  await expect(row.getByText('Blocked', { exact: true })).toBeVisible();
  await expect(row).toContainText('Docker is not running.');

  await BenchContainers.report('studio-mac', 'unreported');
  await expect(row).toHaveCount(0);
});

test('a long reason stays inside the bench page at 390 px', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await BenchContainers.report('studio-mac', 'blocked-long');
  await BenchContainers.open('studio-mac');

  const row = BenchContainers.row();
  await expect(row).toContainText('very-long-socket-path');
  expect(await BenchContainers.overflow()).toBeLessThanOrEqual(0);
  const box = await row.boundingBox();
  expect(box?.height ?? 0).toBeLessThanOrEqual(200);
});

for (const viewport of [
  { name: 'desktop', size: { width: 1280, height: 900 } },
  { name: 'phone', size: { width: 390, height: 844 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the Containers row on the bench page at ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      await BenchContainers.open('studio-mac');
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);

      for (const state of ['ready', 'blocked'] as const) {
        await BenchContainers.report('studio-mac', state);
        const row = BenchContainers.row();
        await expect(row).toContainText(
          state === 'ready' ? 'OrbStack' : 'Blocked',
        );
        await row.evaluate((element) =>
          element.scrollIntoView({ block: 'center' }),
        );
        expect(await BenchContainers.overflow()).toBeLessThanOrEqual(0);
        await ScreenShot.attachWindow({
          page,
          name: `bench-containers-${state}-${viewport.name}-${scheme}.png`,
          testInfo,
        });
      }
    });
  }
}
