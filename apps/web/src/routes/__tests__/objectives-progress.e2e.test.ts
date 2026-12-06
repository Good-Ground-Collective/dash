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
  {
    name: 'desktop',
    width: 1280,
    height: 800,
    ringColumn: 44,
    menu: 32,
    gap: 20,
    objectiveRing: 30,
    epicRing: 22,
    objectivePadding: 16,
    epicPadding: 12,
  },
  {
    name: 'phone',
    width: 390,
    height: 844,
    ringColumn: 30,
    menu: 20,
    gap: 12,
    objectiveRing: 26,
    epicRing: 20,
    objectivePadding: 16,
    epicPadding: 8,
  },
]) {
  test(`objective and epic rows follow the ring grid at ${viewport.name} width`, async () => {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await objectives.scenario('populated');
    await objectives.open('?show=parked,done');

    const objective = await EpicGeometries.columns(
      objectives.main().locator('[data-objective="PVT_launch"] > .head'),
    );
    expect(objective).toMatchObject({
      ringColumn: viewport.ringColumn,
      ringSize: viewport.objectiveRing,
      menuWidth: viewport.menu,
      columnGap: viewport.gap,
      paddingTop: viewport.objectivePadding,
      paddingBottom: viewport.objectivePadding,
    });

    const epic = await EpicGeometries.columns(
      objectives.main().locator('[data-objective="E_passkeys"] > .summary'),
    );
    expect(epic).toMatchObject({
      ringColumn: viewport.ringColumn,
      ringSize: viewport.epicRing,
      menuWidth: viewport.menu,
      columnGap: viewport.gap,
      paddingTop: viewport.epicPadding,
      paddingBottom: viewport.epicPadding,
    });
    if (viewport.name === 'desktop') {
      expect(epic.menuHeight, 'the menu is a square').toBe(viewport.menu);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  });
}

test('pills sit on their own row under the title on desktop and phone, and an objective with none is one line', async () => {
  try {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await objectives.scenario('populated');
      await objectives.open();

      const launch = objectives.main().locator('[data-objective="PVT_launch"]');
      const title = await launch
        .getByRole('heading', { level: 3 })
        .getByRole('link')
        .boundingBox();
      const pills = await launch.locator('.head .badges').boundingBox();
      expect(title, 'title').not.toBeNull();
      expect(pills, 'pills').not.toBeNull();
      expect(pills?.y ?? 0, 'pills below the title').toBeGreaterThanOrEqual(
        (title?.y ?? 0) + (title?.height ?? 0) - 1,
      );
      expect(pills?.x, 'pills align with the title').toBe(title?.x);
    }

    await objectives.scenario('dash-v1');
    await objectives.open();
    const fresh = objectives.main().locator('[data-objective="PVT_fresh"]');
    await expect(fresh.locator('.badges')).toHaveCount(0);
    await expect(fresh.locator('.head .text')).toHaveCSS('display', 'grid');
    const text = await fresh.locator('.head .text').boundingBox();
    const heading = await fresh
      .getByRole('heading', { level: 3 })
      .boundingBox();
    expect(text?.height, 'no empty pill row').toBeLessThanOrEqual(
      (heading?.height ?? 0) + 1,
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    await objectives.scenario('populated');
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
    await objectives.scenario('populated');
  }
});

test('the legend lists a swatch, a bold count and a label per non-zero stage, opening on hover and closing when the pointer leaves', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.open('?show=parked,done');

  const partners = objectives.main().locator('[data-objective="E_partners"]');
  const ring = partners.getByRole('button', {
    name: '66 done, 12 in review, 11 open',
    exact: true,
  });
  const tip = partners.locator('.tip');
  await expect(tip).toBeHidden();

  await ring.hover();
  await expect(tip).toBeVisible();
  const lines = tip.locator('[data-legend]');
  await expect(lines).toHaveCount(3);
  await expect(lines.locator('b')).toHaveText(['66', '12', '11']);
  await expect(lines).toHaveText([/done$/u, /in review$/u, /open$/u]);
  await expect(lines.locator('.swatch')).toHaveCount(3);
  expect(
    await lines
      .locator('b')
      .first()
      .evaluate((node) => Number(getComputedStyle(node).fontWeight)),
  ).toBeGreaterThanOrEqual(600);

  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
});

test('a complete ring fills solid green with a check and its legend starts with All tickets closed, and an empty ring says No progress yet', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.open('?show=parked,done');

  const retired = objectives.main().locator('[data-objective="E_retire"]');
  const done = retired.getByRole('button', {
    name: 'All tickets closed, 5 done',
    exact: true,
  });
  await expect(done).toHaveAttribute('data-ring', 'complete');
  await expect(done.locator('.solid')).toHaveCount(1);
  await expect(done.locator('.check')).toHaveCount(1);
  await expect(done.locator('[data-stage]')).toHaveCount(0);
  await done.hover();
  await expect(retired.locator('.tip .line').first()).toHaveText(
    'All tickets closed',
  );
  await expect(retired.locator('.tip [data-legend]')).toHaveText([/5\s+done/u]);

  const statusPage = objectives.main().locator('[data-objective="E_status"]');
  const empty = statusPage.getByRole('button', {
    name: 'No progress yet',
    exact: true,
  });
  await expect(empty).toHaveAttribute('data-ring', 'empty');
  await expect(empty.locator('[data-stage], .solid')).toHaveCount(0);
  await empty.hover();
  await expect(statusPage.locator('.tip')).toHaveText('No progress yet');
  await page.mouse.move(0, 0);
});

test('an initiative’s complete ring says All epics closed', async () => {
  await objectives.open('?show=parked,done');

  const beta = objectives.main().locator('[data-objective="PVT_beta"]');
  const ring = beta.getByRole('button', {
    name: 'All epics closed, 1 done',
    exact: true,
  });
  await ring.focus();
  await expect(beta.locator('.head .tip .line').first()).toHaveText(
    'All epics closed',
  );
});

test('the legend opens by keyboard focus and closes on blur', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.open('?show=parked,done');

  const standards = objectives.main().locator('[data-objective="E_standards"]');
  const ring = standards.getByRole('button', {
    name: '66 done, 12 in review, 1 open',
    exact: true,
  });
  const tip = standards.locator('.tip');
  await expect(tip).toBeHidden();

  await page.keyboard.press('Shift');
  await ring.focus();
  await expect(ring).toBeFocused();
  await expect(tip).toBeVisible();
  await ring.blur();
  await expect(tip).toBeHidden();

  await ring.press('Enter');
  await expect(tip).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(tip).toBeHidden();

  const initiative = objectives
    .main()
    .locator('[data-objective="PVT_docs"] > .head');
  await initiative.getByRole('button', { name: /^100 done/u }).focus();
  await expect(initiative.locator('.tip')).toBeVisible();
});

test('Escape with no legend showing does not suppress a later focus or hover', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.open('?show=parked,done');
  await page.mouse.move(0, 0);

  const standards = objectives.main().locator('[data-objective="E_standards"]');
  const partners = objectives.main().locator('[data-objective="E_partners"]');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift');
  await standards
    .getByRole('button', { name: '66 done, 12 in review, 1 open', exact: true })
    .focus();
  await expect(standards.locator('.tip')).toBeVisible();
  await standards
    .getByRole('button', { name: '66 done, 12 in review, 1 open', exact: true })
    .blur();

  await page.keyboard.press('Escape');
  await partners
    .getByRole('button', {
      name: '66 done, 12 in review, 11 open',
      exact: true,
    })
    .hover();
  await expect(partners.locator('.tip')).toBeVisible();
  await page.mouse.move(0, 0);
});

test('a tap opens the legend, another tap elsewhere or Escape closes it, and only one is open at a time', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await objectives.open('?show=parked,done');

  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  const billing = objectives.main().locator('[data-objective="E_billing"]');
  const passkeysTip = passkeys.locator('.tip');
  const billingTip = billing.locator('.tip');

  await passkeys.locator('.ring').click();
  await expect(passkeysTip).toBeVisible();
  await expect(passkeysTip.locator('[data-legend]')).toHaveCount(3);

  await billing.locator('.ring').click();
  await expect(billingTip).toBeVisible();
  await expect(passkeysTip).toBeHidden();

  await page.mouse.move(0, 0);
  await expect(billingTip, 'a tap keeps it open').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(billingTip).toBeHidden();

  await billing.locator('.ring').click();
  await expect(billingTip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(billingTip).toBeVisible();
  await page.getByRole('heading', { level: 1, name: 'Objectives' }).click();
  await expect(billingTip).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('review has its own colour, not the warning one, on the ring and its legend swatch', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.open();

  const passkeys = objectives.main().locator('[data-objective="E_passkeys"]');
  const colours = await passkeys.evaluate((row) => {
    const colour = (
      selector: string,
      property: 'stroke' | 'backgroundColor',
    ) => {
      const part = row.querySelector(selector);
      if (part === null) throw new Error(`${selector} is missing`);
      return getComputedStyle(part)[property];
    };
    const probe = document.createElement('span');
    probe.style.color = 'var(--warn)';
    row.append(probe);
    const warn = getComputedStyle(probe).color;
    probe.remove();
    return {
      warn,
      arc: colour('.arc.review', 'stroke'),
      swatch: colour('.swatch.review', 'backgroundColor'),
    };
  });
  expect(colours.arc).toBe(colours.swatch);
  expect(colours.arc).not.toBe(colours.warn);
});

test('a long epic title takes at most two lines at desktop and three on a phone', async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await objectives.open('?show=parked,done');

  const title = objectives
    .epicRow('Onboarding Checklist: Welcome Reminder Emails')
    .locator('.summary .title');
  await expect(title).toBeVisible();
  expect(await EpicGeometries.lineCount(title)).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await EpicGeometries.lineCount(title)).toBeLessThanOrEqual(3);
  await page.setViewportSize({ width: 1280, height: 800 });
});
