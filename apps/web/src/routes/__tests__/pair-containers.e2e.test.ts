import { expect, type Locator, type Page, test } from '@playwright/test';

import { PairDaemon } from './support/bench-pairing/pair-daemon.ts';
import { projectSettingsSchema } from './support/bench-pairing/pair-wire.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The pairing page's Containers row, and the stub's control over what a bench reports for it. */
class PairContainers {
  static async enterCode(code: string): Promise<void> {
    await page.goto('/pair');
    await page.getByLabel('Code', { exact: true }).fill(code);
    await page.getByRole('button', { name: 'Continue' }).click();
  }

  /** Approves, and waits for the page to have read the benches, which it does once it is listening. */
  static async approveAndFollow(benchId: string): Promise<void> {
    const read = page.waitForResponse((response) =>
      response.url().endsWith('/api/benches'),
    );
    await page.getByLabel('Bench ID').fill(benchId);
    await page.getByRole('button', { name: 'Approve' }).click();
    await read;
  }

  static async report(
    benchId: string,
    name: 'ready' | 'blocked',
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/benches/__stub/containers?benchId=${benchId}&name=${name}`,
    );
  }

  static term(): Locator {
    return page.getByRole('term').filter({ hasText: 'Containers' });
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
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the approved bench’s Containers row appears once that bench reports, and not before approval', async () => {
  const daemon = await PairDaemon.ask({ page, missionControl });
  await page.setViewportSize({ width: 1280, height: 900 });
  await PairContainers.enterCode(daemon.shownCode);
  await page.getByLabel('Bench ID').fill('container-box');
  await expect(PairContainers.term()).toHaveCount(0);

  await PairContainers.approveAndFollow('container-box');
  await expect(
    page.getByRole('heading', { name: 'Bench approved' }),
  ).toBeVisible();
  await expect(PairContainers.term()).toHaveCount(0);

  await PairContainers.report('another-box', 'blocked');
  await PairContainers.report('container-box', 'ready');
  await expect(PairContainers.term()).toBeVisible();
  await expect(page.getByRole('definition')).toHaveText('OrbStack 28.5.2');
  await expect(page.getByText('Docker is not running.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Pair another bench' }).click();
  await expect(PairContainers.term()).toHaveCount(0);
});

for (const viewport of [
  { name: 'desktop', size: { width: 1280, height: 900 } },
  { name: 'phone', size: { width: 390, height: 844 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the approved bench’s Containers row at ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      const benchId = `shown-${viewport.name}-${scheme}`;
      const daemon = await PairDaemon.ask({ page, missionControl });
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      await PairContainers.enterCode(daemon.shownCode);
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      await PairContainers.approveAndFollow(benchId);

      await PairContainers.report(benchId, 'blocked');

      await expect(PairContainers.term()).toBeVisible();
      expect(await PairContainers.overflow()).toBeLessThanOrEqual(0);
      await ScreenShot.attachWindow({
        page,
        name: `pair-containers-${viewport.name}-${scheme}.png`,
        testInfo,
      });
    });
  }
}
