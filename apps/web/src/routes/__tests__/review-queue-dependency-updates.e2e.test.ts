import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const flaggedBump = 'Bump left-pad from 1.3.0 to 1.3.1';
const suffixedBump = 'Update lint-rules to v9';
const groupTitles = [
  'Drop the legacy export job',
  'Rotate the staging deploy key',
  'Rate-limit the public search',
  'Move settings to the new form layout',
];

/** The review queue's Dependency updates section. */
class Updates {
  static section(): ReturnType<Page['locator']> {
    return page.locator('details.updates');
  }

  static reviewTab(): ReturnType<Page['getByRole']> {
    return page.getByRole('link', { name: /^Review requests/u });
  }

  static selected(): ReturnType<Page['locator']> {
    return page.locator('[aria-current="true"]');
  }

  /** Presses j once per request outside the section, showing each one is selected in turn. */
  static async walkPastGroups(): Promise<void> {
    for (const title of groupTitles) {
      await page.keyboard.press('j');
      await expect(Updates.selected()).toContainText(title);
    }
  }

  /** Opens the section and waits for the queue to hear of it: a details element announces opening in the next frame, not at the click. */
  static async open(): Promise<void> {
    await Updates.section().locator('summary').click();
    await expect(Updates.section()).toHaveAttribute('open');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
  }

  static async load(): Promise<void> {
    await page.goto('/github?tab=review');
    await page.locator('.queue[data-ready]').waitFor();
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

test.beforeEach(async () => {
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=dependency-updates`,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await Updates.load();
});

test('bot requests wait in a collapsed Dependency updates section with a count, and the tab count leaves them out', async () => {
  await expect(Updates.reviewTab()).toHaveText(
    /^Review requests\s*4\s*in total$/u,
  );
  await expect(Updates.section()).toContainText('Dependency updates');
  await expect(Updates.section().locator('summary .count')).toHaveText(
    /^2\s*in total$/u,
  );
  await expect(Updates.section()).not.toHaveAttribute('open');
  await expect(page.locator('.title', { hasText: flaggedBump })).toBeHidden();
  for (const name of [
    'Needs a human',
    'Bot approved / skim',
    'Waiting on author',
  ]) {
    await expect(
      page.getByRole('region', { name, exact: true }),
    ).not.toContainText(/left-pad|lint-rules/u);
  }

  await Updates.open();
  await expect(Updates.section()).toContainText(flaggedBump);
  await expect(Updates.section()).toContainText(suffixedBump);
  await expect(
    Updates.section().getByRole('link', { name: new RegExp(flaggedBump, 'u') }),
  ).toHaveAttribute('href', /\/github\/pulls\/acme-labs%2Fapi%2Fpull%2F501$/u);
});

test('j walks past the groups into the open section, and Enter opens the pull request in Dash', async () => {
  await Updates.open();
  await Updates.walkPastGroups();

  await page.keyboard.press('j');
  await expect(Updates.selected()).toContainText(flaggedBump);
  await page.keyboard.press('j');
  await expect(Updates.selected()).toContainText(suffixedBump);
  await page.keyboard.press('k');
  await expect(Updates.selected()).toContainText(flaggedBump);
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(
    /\/github\/pulls\/acme-labs%2Fapi%2Fpull%2F501$/u,
  );
});

test('the keys skip the section while it is closed', async () => {
  await Updates.walkPastGroups();
  await page.keyboard.press('j');

  await expect(Updates.selected()).toContainText(groupTitles[3] ?? '');
});

test('s snoozes a selected bot request into Snoozed, not back into Dependency updates', async () => {
  await Updates.open();
  await Updates.walkPastGroups();
  await page.keyboard.press('j');
  await expect(Updates.selected()).toContainText(flaggedBump);
  await page.keyboard.press('s');
  await page.getByRole('button', { name: /^2 hours/u }).click();

  const snoozed = page.locator('details.snoozed');
  await expect(snoozed.locator('summary .count')).toHaveText(/^1\s*in total$/u);
  const snoozedBox = await snoozed.boundingBox();
  const updatesBox = await Updates.section().boundingBox();
  expect(updatesBox?.y ?? 0).toBeGreaterThan(snoozedBox?.y ?? 0);
  await expect(Updates.section().locator('summary .count')).toHaveText(
    /^1\s*in total$/u,
  );
  await expect(Updates.section()).not.toContainText(flaggedBump);
  await snoozed.locator('summary').click();
  await expect(snoozed).toContainText(flaggedBump);
});

test('on a phone the section has no sideways scroll and tall tap targets', async () => {
  await page.setViewportSize(phone);
  await Updates.load();

  await TapTargets.expectTallEnough(Updates.section().locator('summary'));
  await Updates.open();
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: `Snooze ${flaggedBump}` }),
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
