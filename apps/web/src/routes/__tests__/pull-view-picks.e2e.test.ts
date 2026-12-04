import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import {
  ReviewPicksDriver,
  reviewRequest,
} from './support/live/review-picks/review-picks-driver.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl: string;
let picks: ReviewPicksDriver;

const pickedAtHead = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const fileLink = `https://github.com/acme-labs/api/blob/${pickedAtHead}/src/cart.ts#L40-L52`;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  picks = new ReviewPicksDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.request.post(
    `${missionControl}/integrations/github/__stub/pull-details?name=normal`,
  );
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await picks.reset();
});

test('the panel sits right after the description and labels the picks as suggestions at the commit they were made at', async () => {
  await picks.open();

  const headings = page.getByRole('heading', { level: 2 });
  await expect(headings.nth(0)).toHaveText('Description');
  await expect(headings.nth(1)).toHaveText('Read these lines');
  const panel = picks.panel();
  await expect(panel).toContainText('Suggestions, not a review');
  await expect(panel).toContainText('Picked at a1b2c3d');
  await expect(panel).not.toContainText('The PR has new commits since');
  await expect(panel).not.toContainText('Picked from part of the diff');
  await expect(panel).not.toContainText(/reviewed/iu);
});

test('each pick shows its path, line range, reason and lines, colored by kind, with the lines left out counted', async () => {
  await picks.open();

  const first = picks.panel().getByRole('listitem').first();
  await expect(first.getByText('src/cart.ts', { exact: true })).toBeVisible();
  await expect(first).toContainText('lines 40–52');
  await expect(first).toContainText('Changes how the cart total is rounded.');
  await expect(first).toContainText(
    '+  return Math.round(sum(items) * 100) / 100;',
  );
  await expect(first).toContainText('-  return sum(items);');
  await expect(first).toContainText('+9 more lines');

  const background = async (selector: string) =>
    first
      .locator(selector)
      .first()
      .evaluate((line) => getComputedStyle(line).backgroundColor);
  const added = await background('.line.added');
  const removed = await background('.line.removed');
  const context = await background('.line.context');
  expect(new Set([added, removed, context]).size).toBe(3);

  const font = await first
    .locator('pre')
    .evaluate((block) => getComputedStyle(block).fontFamily);
  expect(font.toLowerCase()).toMatch(/mono|menlo|consolas|courier/u);
});

test('line text is shown as text, never as markup', async () => {
  await picks.open();

  await expect(picks.panel()).toContainText(
    '<img src="x" onerror="window.__injected = true">',
  );
  await expect(picks.panel().locator('pre img')).toHaveCount(0);
  expect(await page.evaluate(() => Object.hasOwn(window, '__injected'))).toBe(
    false,
  );
});

test('each pick links to its file on GitHub at the commit it was picked at, in a new tab', async () => {
  await picks.open();

  const link = picks
    .panel()
    .getByRole('link', { name: /View file on GitHub/u })
    .first();
  await expect(link).toHaveAttribute('href', fileLink);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');

  const second = picks
    .panel()
    .getByRole('link', { name: /View file on GitHub/u })
    .nth(1);
  await expect(second).toHaveAttribute(
    'href',
    `https://github.com/acme-labs/api/blob/${pickedAtHead}/src/exports/summary%20file.ts#L1-L4`,
  );
});

test('picks made at an earlier commit say the pull request has new commits since', async () => {
  await picks.scenario('stale');
  await picks.open();

  await expect(picks.panel()).toContainText('Picked at f0e1d2c');
  await expect(picks.panel()).toContainText('The PR has new commits since');
});

test('picks from part of the diff say so', async () => {
  await picks.scenario('truncated');
  await picks.open();

  await expect(picks.panel()).toContainText('Picked from part of the diff');
});

test('an empty, a failed and a not-yet-picked set each have their own line', async () => {
  for (const [scenario, line] of [
    ['empty', 'No hunks to pick from.'],
    ['failed', 'Couldn’t pick lines.'],
    ['none', 'No picks yet.'],
  ] as const) {
    await picks.scenario(scenario);
    await picks.open();

    await expect(picks.panel()).toContainText(line);
    await expect(picks.panel().getByRole('listitem')).toHaveCount(0);
    await expect(picks.reEvaluate()).toBeEnabled();
  }
});

test('at the budget cap the panel says picks are paused until the reset day, and Re-evaluate is off', async () => {
  await picks.scenario('paused');
  await picks.open();

  await expect(picks.panel()).toContainText(
    'Picks paused: budget, resets 1 January',
  );
  await expect(picks.reEvaluate()).toBeDisabled();
  await expect(picks.panel()).toContainText('Picked at a1b2c3d');
});

test('without an OpenAI key the panel says picks are off and has no button', async () => {
  await picks.scenario('not-configured');
  await picks.open();

  await expect(picks.panel()).toContainText('Picks are off');
  await expect(picks.reEvaluate()).toHaveCount(0);
});

test('a picks read that fails leaves a quiet notice and the rest of the page working', async () => {
  await picks.scenario('down');
  await page.goto(`/github/pulls/${encodeURIComponent(reviewRequest)}`);

  await expect(picks.panel()).toContainText(
    'The lines picked for this pull request could not be loaded.',
  );
  await expect(picks.panel()).toContainText('Suggestions, not a review');
  await expect(
    page.getByRole('region', { name: 'Description', exact: true }),
  ).toContainText('Retires the nightly export job');
  await expect(page.getByRole('group', { name: 'Review' })).toBeVisible();
});

test('Re-evaluate shows it is working until the ready event for this pull request, then shows the new picks and returns focus', async () => {
  await picks.open();
  await expect(picks.panel()).not.toContainText('The PR has new commits since');

  await picks.reEvaluate().click();

  await expect(
    picks.panel().getByRole('button', { name: 'Re-evaluating…' }),
  ).toBeDisabled();
  await expect(picks.panel().locator('[aria-busy="true"]')).toHaveCount(1);

  await picks.finish({ id: 'acme-labs/web/pull/90', name: 'stale' });
  await expect(
    picks.panel().getByRole('button', { name: 'Re-evaluating…' }),
  ).toBeDisabled();
  await expect(picks.panel()).not.toContainText('The PR has new commits since');

  await picks.finish({ name: 'stale' });
  await picks.finish({ name: 'stale' });

  await expect(picks.panel()).toContainText('The PR has new commits since');
  await expect(picks.reEvaluate()).toHaveText('Re-evaluate');
  await expect(picks.reEvaluate()).toBeEnabled();
  await expect(picks.reEvaluate()).toBeFocused();
  await expect(picks.panel().locator('[aria-busy="true"]')).toHaveCount(0);
});

test('a failed run leaves the earlier picks as they were', async () => {
  await picks.open();

  await picks.reEvaluate().click();
  await expect(picks.reEvaluate()).toBeDisabled();
  await picks.finish({ outcome: 'failed' });

  await expect(picks.reEvaluate()).toBeEnabled();
  await expect(picks.panel()).toContainText('src/cart.ts');
  await expect(picks.panel()).toContainText('Picked at a1b2c3d');
});

test('a run that finds the budget used shows the pause', async () => {
  await picks.open();

  await picks.reEvaluate().click();
  await picks.finish({ outcome: 'budget_reached', name: 'paused' });

  await expect(picks.panel()).toContainText(
    'Picks paused: budget, resets 1 January',
  );
  await expect(picks.reEvaluate()).toBeDisabled();
});

test('a rate-limited Re-evaluate says how long to wait in an alert and returns focus to the button', async () => {
  await picks.refuse('rate-limited');
  await picks.open();

  await picks.reEvaluate().click();

  await expect(picks.panel().getByRole('alert')).toHaveText(
    'You’ve re-evaluated this a lot lately. Try again in 4 minutes.',
  );
  await expect(picks.reEvaluate()).toHaveText('Re-evaluate');
  await expect(picks.reEvaluate()).toBeEnabled();
  await expect(picks.reEvaluate()).toBeFocused();
});

test('at 390 px the panel has no sideways page scroll, the code block scrolls inside it, and the controls are tap targets', async () => {
  await page.setViewportSize(phone);
  await picks.open();

  await TapTargets.expectTallEnough(picks.reEvaluate());
  await TapTargets.expectTallEnough(
    picks
      .panel()
      .getByRole('link', { name: /View file on GitHub/u })
      .first(),
  );
  expect(await picks.overflow()).toBeLessThanOrEqual(0);

  const wide = picks.panel().locator('pre').nth(1);
  const scrolls = await wide.evaluate(
    (block) => block.scrollWidth > block.clientWidth,
  );
  expect(scrolls).toBe(true);
  const box = await wide.boundingBox();
  const panel = await picks.panel().boundingBox();
  if (box === null || panel === null) {
    throw new Error('The code block and the panel must both be laid out');
  }
  expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
  expect(panel.x + panel.width).toBeLessThanOrEqual(phone.width);
});

const states = [
  { name: 'picked', scenario: 'fresh' },
  { name: 'outdated', scenario: 'stale' },
  { name: 'truncated', scenario: 'truncated' },
  { name: 'empty', scenario: 'empty' },
  { name: 'failed', scenario: 'failed' },
  { name: 'budget-paused', scenario: 'paused' },
  { name: 'not-configured', scenario: 'not-configured' },
  { name: 're-evaluate-in-flight', scenario: 'fresh', action: 'in-flight' },
  {
    name: 'rate-limited',
    scenario: 'fresh',
    action: 'rate-limited',
  },
] as const;

const sizes = [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
] as const;

for (const state of states) {
  test(`screenshots: ${state.name}`, async () => {
    const testInfo = test.info();
    test.setTimeout(90_000);
    await picks.scenario(state.scenario);
    if ('action' in state && state.action === 'rate-limited') {
      await picks.refuse('rate-limited');
    }

    try {
      for (const mode of ['light', 'dark'] as const) {
        await page.request.post(
          `${missionControl}/api/auth/appearance/update`,
          {
            data: { theme: 'characters', mode },
          },
        );
        for (const { name, size } of sizes) {
          await page.setViewportSize(size);
          await picks.open();
          await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
          if ('action' in state) {
            await picks.reEvaluate().click();
            if (state.action === 'in-flight') {
              await expect(picks.reEvaluate()).toHaveText('Re-evaluating…');
            } else {
              await expect(picks.panel().getByRole('alert')).toBeVisible();
            }
          }
          await ScreenShot.attach({
            page,
            name: `${state.name}-${name}-${mode}`,
            testInfo,
          });
          await ScreenShot.attachPart({
            part: picks.panel(),
            name: `${state.name}-${name}-${mode}-panel`,
            testInfo,
          });
        }
      }
    } finally {
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme: 'characters', mode: 'light' },
      });
    }
  });
}
