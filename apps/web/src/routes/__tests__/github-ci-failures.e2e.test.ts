import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Drives the stub's GitHub state and finds the CI tab's parts on the page. */
class Ci {
  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/integrations/github/__stub/feed?name=${name}`,
    );
  }

  static group(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name, exact: true });
  }

  static tile(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: new RegExp(`^${name}`, 'u') });
  }

  static twoFailureSquare(): ReturnType<Page['getByRole']> {
    return page.getByRole('button', {
      name: 'acme-labs/web: Deploy to Staging, Deploy to Production failing',
      exact: true,
    });
  }

  static async openRepositorySheet(): Promise<ReturnType<Page['getByRole']>> {
    await Ci.twoFailureSquare().click();
    await page
      .getByRole('dialog', { name: 'Deploy to Staging' })
      .getByRole('button', { name: 'All checks for this repo' })
      .click();
    const sheet = page.getByRole('dialog', { name: 'acme-labs/web' });
    await expect(sheet).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Deploy to Staging' }),
    ).toHaveCount(0);
    return sheet;
  }

  static async cancelledJobReport(): Promise<void> {
    await page.route('**/integrations/github/check-jobs/123', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jobName: 'Deploy to Staging',
          jobUrl: 'https://github.com/acme-labs/web/actions/runs/42/job/123',
          runNumber: 42,
          runUrl: 'https://github.com/acme-labs/web/actions/runs/42',
          branch: 'main',
          headSha: 'c0ffee2',
          commitMessage: null,
          conclusion: 'cancelled',
          startedAt: null,
          steps: [
            {
              number: 1,
              name: 'Checkout',
              conclusion: 'cancelled',
              durationSeconds: null,
            },
          ],
          failingStep: null,
        }),
      });
    });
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

test('a job cancelled before any step failed says so', async () => {
  await Ci.scenario('ci-states');
  await Ci.cancelledJobReport();
  await page.goto('/github?tab=ci');
  await page
    .getByRole('button', { name: 'acme-labs/web: Deploy to Staging failing' })
    .click();
  const modal = page.getByRole('dialog', { name: 'Deploy to Staging' });
  await expect(modal).toContainText(
    'This job was cancelled before a step failed.',
  );
  await page.keyboard.press('Escape');
  await page.unroute('**/integrations/github/check-jobs/123');
});

test('a pull request’s “Needs a look” row opens its failing checks, each on the branch the pull request is opened from', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci');
  const row = Ci.group('Needs a look').getByRole('button', {
    name: /acme-labs\/web#90/u,
  });
  await row.click();

  const modal = page.getByRole('dialog', { name: 'build' });
  await expect(modal).toContainText('1 of 2');
  await modal.getByRole('button', { name: 'Next failing check' }).click();
  const second = page.getByRole('dialog', { name: 'codecov/patch' });
  await expect(second).toContainText('2 of 2');
  await expect(second).toContainText(
    'acme-labs/web · feature/pull-90 · a1b2c3d',
  );
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('a “Needs a look” line with one watched failure opens that check', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci');
  const line = Ci.group('Needs a look').getByRole('button', {
    name: /acme-labs\/web · main/u,
  });
  await line.click();

  await expect(
    page.getByRole('dialog', { name: 'Deploy to Staging' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(line).toBeFocused();
});

const twoFailures = 'acme-labs/web: Deploy to Staging, Deploy to Production';

test.describe('a repository with two watched failures', () => {
  test.beforeEach(async () => {
    await Ci.scenario('ci-multi-failure');
    await page.goto('/github?tab=ci');
  });

  test('its square opens the first failure, with the other one a step away', async () => {
    const square = page.getByRole('button', {
      name: `${twoFailures} failing`,
      exact: true,
    });
    await square.click();

    const modal = page.getByRole('dialog', { name: 'Deploy to Staging' });
    await expect(modal).toContainText('1 of 2');
    await modal.getByRole('button', { name: 'Next failing check' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Deploy to Production' }),
    ).toContainText('Deploys are frozen until Monday');
    await page.keyboard.press('Escape');
    await expect(square).toBeFocused();
  });

  test('its “Needs a look” line opens the same modal', async () => {
    const line = Ci.group('Needs a look').getByRole('button', {
      name: /acme-labs\/web · main/u,
    });
    await expect(line).toContainText('Deploy to Staging, Deploy to Production');
    await line.click();

    await expect(
      page.getByRole('dialog', { name: 'Deploy to Staging' }),
    ).toContainText('1 of 2');
    await page.keyboard.press('Escape');
    await expect(line).toBeFocused();
  });
});

test.describe('the slide-out of a repository, reached from the check modal', () => {
  test.beforeEach(async () => {
    await Ci.scenario('ci-multi-failure');
    await page.goto('/github?tab=ci');
  });

  test('lists every failure, each with a visible Details button and a quieter GitHub link', async () => {
    const sheet = await Ci.openRepositorySheet();

    for (const name of ['Deploy to Staging', 'Deploy to Production']) {
      const row = sheet.getByRole('button', { name });
      await expect(row).toContainText('Details');
      await expect(row).toBeVisible();
      expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await expect(
        sheet.getByRole('link', { name: `Open ${name} on GitHub` }),
      ).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(Ci.twoFailureSquare()).toBeFocused();
  });

  test('closes by its close button, restoring focus to the square', async () => {
    const sheet = await Ci.openRepositorySheet();

    await sheet.getByRole('button', { name: 'Close' }).click();

    await expect(sheet).toBeHidden();
    await expect(Ci.twoFailureSquare()).toBeFocused();
  });

  test('closes by its scrim', async () => {
    const sheet = await Ci.openRepositorySheet();

    const box = await sheet.boundingBox();
    if (box === null) {
      throw new Error('The open sheet has a bounding box');
    }
    await page.mouse.click(box.x / 2, box.y + box.height / 2);

    await expect(sheet).toBeHidden();
    await expect(Ci.twoFailureSquare()).toBeFocused();
  });

  test('gets focus back on a row when the modal opened from it closes', async () => {
    const sheet = await Ci.openRepositorySheet();
    const row = sheet.getByRole('button', { name: 'Deploy to Production' });
    await row.click();
    const modal = page.getByRole('dialog', { name: 'Deploy to Production' });
    await expect(modal).toContainText('Deploys are frozen until Monday');

    await page.keyboard.press('Escape');

    await expect(modal).toBeHidden();
    await expect(sheet).toBeVisible();
    await expect(row).toBeFocused();

    await row.click();
    await page
      .getByRole('dialog', { name: 'Deploy to Production' })
      .getByRole('button', { name: 'Close' })
      .click();
    await expect(row).toBeFocused();
  });
});

test.describe('the switcher on a repository with three watched failures', () => {
  test.beforeEach(async () => {
    await Ci.scenario('ci-three-failures');
    await page.goto('/github?tab=ci');
  });

  test('shows the position, and moves by buttons and arrow keys, wrapping at the ends', async () => {
    const square = page.getByRole('button', { name: /^acme-labs\/web:/u });
    await square.click();
    const modal = page.getByRole('dialog');

    await expect(modal).toContainText('1 of 3');
    await expect(
      modal.getByRole('button', { name: 'Next failing check' }),
    ).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(modal).toContainText('Deploy to Production');
    await expect(modal).toContainText('2 of 3');
    await modal.getByRole('button', { name: 'Next failing check' }).click();
    await expect(modal).toContainText('3 of 3');

    await modal.getByRole('button', { name: 'Next failing check' }).click();
    await expect(modal).toContainText('1 of 3');
    await modal.getByRole('button', { name: 'Previous failing check' }).click();
    await expect(modal).toContainText('3 of 3');
    await page.keyboard.press('ArrowLeft');
    await expect(modal).toContainText('2 of 3');

    const next = await modal
      .getByRole('button', { name: 'Next failing check' })
      .boundingBox();
    expect(Math.min(next?.width ?? 0, next?.height ?? 0)).toBeGreaterThan(43);

    await page.keyboard.press('Escape');
    await expect(square).toBeFocused();
  });

  test('fills the screen at 390 px without scrolling sideways', async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole('button', { name: /^acme-labs\/web:/u }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toContainText('1 of 3');
    const box = await modal.boundingBox();
    expect(box?.width).toBe(390);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await page.setViewportSize({ width: 1280, height: 800 });
  });
});

test.describe('every other place a failing check shows', () => {
  test.beforeEach(async () => {
    await Ci.scenario('ci-states');
  });

  test('a row in “Your PRs failing” opens that pull request’s failing checks', async () => {
    await page.goto('/github?tab=ci');
    await Ci.tile('Your PRs failing').click();
    const sheet = page.getByRole('dialog', {
      name: 'Your PRs with failing checks',
    });
    const row = sheet.getByRole('button', {
      name: /Show sync freshness on the dashboard/u,
    });
    await expect(row).toContainText('Details');
    await row.click();

    await expect(page.getByRole('dialog', { name: 'build' })).toContainText(
      '1 of 2',
    );
    await page.keyboard.press('Escape');
    await expect(row).toBeFocused();
  });

  test('the My PRs pill opens the failing checks, and the title still links to GitHub', async () => {
    await page.goto('/github?tab=mine');
    const pill = page.getByRole('button', { name: /2 checks failing/u });
    await pill.click();

    await expect(page.getByRole('dialog', { name: 'build' })).toContainText(
      '1 of 2',
    );
    await page.keyboard.press('Escape');
    await expect(pill).toBeFocused();
    await expect(
      page.getByRole('link', { name: /Show sync freshness on the dashboard/u }),
    ).toHaveAttribute('href', 'https://github.com/acme-labs/web/pull/90');
  });

  test('the Review requests pill opens the pull request’s checks', async () => {
    await page.goto('/github?tab=review');
    const pill = page.getByRole('button', { name: /1 check failing/u });
    await pill.click();

    await expect(
      page.getByRole('dialog', { name: 'Failing checks' }),
    ).toContainText('GitHub did not name the failing checks');
    await page.keyboard.press('Escape');
    await expect(pill).toBeFocused();
  });
});
