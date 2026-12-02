import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { EpicGeometries } from './support/objectives/epic-geometry.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`every epic’s progress is one line of bar and counts at ${viewport.name} width`, async () => {
    await page.setViewportSize(viewport);
    await objectives.scenario('populated');
    await objectives.open('?show=parked,done');

    const meters = objectives
      .main()
      .locator('[aria-label^="Epics in"] .progress');
    expect(await meters.count()).toBeGreaterThanOrEqual(6);
    const layouts = await meters.evaluateAll((nodes) =>
      nodes.map((node) => {
        const parts = Array.from(
          node.querySelectorAll('.track, .count, .plain'),
          (part) =>
            Math.round(
              part.getBoundingClientRect().top +
                part.getBoundingClientRect().height / 2,
            ),
        );
        return { height: node.getBoundingClientRect().height, centres: parts };
      }),
    );
    for (const { height, centres } of layouts) {
      expect(height, 'one line tall').toBeLessThan(32);
      expect(
        Math.max(...centres) - Math.min(...centres),
        'bar and counts share a line',
      ).toBeLessThanOrEqual(2);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  });
}

test('the counts have an accessible name, shown as a tooltip on hover', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.scenario('populated');
  await objectives.open('?show=parked,done');

  const standards = objectives.main().locator('[data-objective="E_standards"]');
  const counts = standards.getByRole('img', {
    name: '66 done, 12 in review, 1 open',
  });
  await expect(counts).toHaveCount(1);
  await expect(counts.locator('[data-count]')).toHaveText(['66', '12', '1']);

  const tip = standards.locator('.tip');
  await expect(tip).toBeHidden();
  await counts.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText('66 done, 12 in review, 1 open');

  const initiativeCounts = objectives
    .main()
    .locator('[data-objective="PVT_docs"] .head .counts');
  await initiativeCounts.focus();
  await expect(
    objectives.main().locator('[data-objective="PVT_docs"] .head .tip'),
  ).toBeVisible();
});

test('review has its own colour, not the warning one, on the bar and its dot', async () => {
  await objectives.scenario('populated');
  await objectives.open();

  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  const colours = await passkeys.evaluate((row) => {
    const colour = (selector: string, property: 'backgroundColor') =>
      getComputedStyle(row.querySelector(selector) ?? row)[property];
    const probe = document.createElement('span');
    probe.style.color = 'var(--warn)';
    row.append(probe);
    const warn = getComputedStyle(probe).color;
    probe.remove();
    return {
      warn,
      segment: colour('.segment.review', 'backgroundColor'),
      dot: colour('.dot.review', 'backgroundColor'),
    };
  });
  expect(colours.segment).toBe(colours.dot);
  expect(colours.segment).not.toBe(colours.warn);
});

test('a long epic title takes at most two lines at desktop', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.scenario('populated');
  await objectives.open('?show=parked,done');

  const title = objectives
    .epicToggle('Onboarding Checklist: Welcome Reminder Emails')
    .locator('.title');
  await expect(title).toBeVisible();
  expect(await EpicGeometries.lineCount(title)).toBeLessThanOrEqual(2);
});
