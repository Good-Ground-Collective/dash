import { expect, type Page, type Request, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import {
  MissionPageDriver,
  missionEpicPath as epicPath,
} from './support/objectives/mission/mission-page-driver.ts';
import { MissionStartDriver } from './support/objectives/mission/mission-start-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';
import { atticId } from './support/tasks/stub-task-benches.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let mission: MissionPageDriver;
let start: MissionStartDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  mission = new MissionPageDriver({ page, missionControl });
  start = new MissionStartDriver({ page, missionControl });
  const objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
  await start.seed();
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await mission.setMission('none');
  await start.readiness('ready');
  await start.answerStart('ok');
  await start.chat('none');
});

for (const { readiness, pill, links } of [
  { readiness: 'ready', pill: 'Ready', links: 0 },
  { readiness: 'bench-warning', pill: 'Warning', links: 0 },
  { readiness: 'bench-failing', pill: 'Blocked', links: 1 },
] as const) {
  test(`the bench row answered ${pill} shows the bench list beside it`, async () => {
    await start.readiness(readiness);
    await start.open(epicPath);

    await expect(start.benchRow()).toContainText(pill);
    await expect(start.benchSelect()).toHaveValue(MissionStartDriver.BENCH_ID);
    await expect(start.benchRow().getByRole('link')).toHaveCount(links);
  });
}

test('a blocked bench row links to the task settings', async () => {
  await start.readiness('bench-failing');
  await start.open(epicPath);

  await expect(
    start.benchRow().getByRole('link', { name: 'Task settings' }),
  ).toHaveAttribute('href', '/settings/tasks');
  await expect(start.benchSelect()).toHaveAccessibleDescription(
    /The bench is full\./u,
  );
  await expect(start.submit()).toBeDisabled();
});

test('the bench list is there before the first answer and after a failed one, and is never replaced', async () => {
  const readiness = await start.holdReadiness();
  const sheet = await start.open(epicPath);
  const row = start.benchRow();
  const select = start.benchSelect();

  await expect(sheet.getByRole('status')).toHaveText('Checking…');
  await expect(select).toHaveValue(MissionStartDriver.BENCH_ID);
  await expect(sheet.locator('[data-check]')).toHaveCount(1);
  await expect(row).not.toContainText(/Ready|Warning|Blocked/u);
  await expect(select).not.toHaveAttribute('aria-describedby');
  await select.focus();
  const original = await select.elementHandle();

  await readiness.fail();
  await expect(sheet.getByRole('alert')).toContainText('didn’t answer');
  await expect(select).toBeFocused();
  await expect(sheet.locator('[data-check]')).toHaveCount(1);
  await expect(row).not.toHaveAttribute('data-status');

  await readiness.answer();
  await sheet.getByRole('button', { name: 'Retry' }).click();
  await expect(row).toContainText('Ready');
  await expect(sheet.locator('[data-check]')).toHaveCount(5);
  expect(await select.evaluate((now, then) => now === then, original)).toBe(
    true,
  );
});

test('choosing a bench asks the checks again in the open sheet and changes no default', async () => {
  const sheet = await start.open(epicPath);
  await expect(start.submit()).toBeEnabled();
  const defaults = await start.benchDefaults();
  const writes: string[] = [];
  const record = (request: Request): void => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      writes.push(`${request.method()} ${request.url()}`);
    }
  };
  page.on('request', record);

  await start.benchSelect().selectOption({ label: 'Attic' });

  await expect
    .poll(async () => (await start.received()).asked.at(-1)?.benchId)
    .toBe(atticId);
  await expect(sheet.locator('section[aria-busy="false"]')).toBeVisible();
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(epicPath);
  page.off('request', record);
  expect(writes).toEqual([]);
  expect(await start.benchDefaults()).toEqual(defaults);

  await start.submit().click();
  await expect(page).toHaveURL(`/tasks/${MissionStartDriver.THREAD_ID}`);
  expect((await start.received()).started.at(-1)).toMatchObject({
    benchId: atticId,
  });
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'narrow phone', size: { width: 375, height: 667 } },
  { name: 'phone', size: phone },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the bench row fits ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);

      for (const readiness of ['ready', 'bench-failing'] as const) {
        await start.readiness(readiness);
        await start.open(epicPath);
        await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
        await expect(start.benchRow()).toHaveAttribute('data-status', /./u);
        await start.benchRow().scrollIntoViewIfNeeded();
        expect(await mission.horizontalOverflow()).toBeLessThanOrEqual(0);

        const row = await start.benchRow().boundingBox();
        const select = await start.benchSelect().boundingBox();
        expect((select?.x ?? 0) + (select?.width ?? 0)).toBeLessThanOrEqual(
          (row?.x ?? 0) + (row?.width ?? 0),
        );
        const pill = await start
          .benchRow()
          .getByText(readiness === 'ready' ? 'Ready' : 'Blocked', {
            exact: true,
          })
          .boundingBox();
        expect(select?.x ?? 0).toBeGreaterThan(
          (pill?.x ?? 0) + (pill?.width ?? 0),
        );
        const targets = [start.benchSelect()];
        if (readiness === 'bench-failing') {
          const link = start.benchRow().getByRole('link');
          const linkBox = await link.boundingBox();
          expect(linkBox?.x ?? 0).toBeGreaterThanOrEqual(
            (select?.x ?? 0) + (select?.width ?? 0),
          );
          expect((linkBox?.y ?? 0) + (linkBox?.height ?? 0) / 2).toBeCloseTo(
            (select?.y ?? 0) + (select?.height ?? 0) / 2,
            0,
          );
          targets.push(link);
        }
        if (viewport.size.width < 640) {
          for (const target of targets) {
            await TapTargets.expectTallEnough(target);
          }
        }
        await ScreenShot.attachWindow({
          page,
          name: `bench-row-${readiness}-${viewport.size.width}-${scheme}.png`,
          testInfo,
        });
      }
    });
  }
}
