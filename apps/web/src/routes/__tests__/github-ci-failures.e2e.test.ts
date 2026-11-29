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

test('a pull request’s check shows the branch the pull request is opened from', async () => {
  await Ci.scenario('ci-states');
  await page.goto('/github?tab=ci');
  await Ci.group('Needs a look')
    .getByRole('button', { name: /acme-labs\/web#90/u })
    .click();
  await page
    .getByRole('dialog', { name: 'Show sync freshness on the dashboard' })
    .getByRole('button', { name: 'codecov/patch' })
    .click();

  const modal = page.getByRole('dialog', { name: 'codecov/patch' });
  await expect(modal).toContainText(
    'acme-labs/web · feature/pull-90 · a1b2c3d',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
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

  test('its square opens the repository’s slide-out, where each failure is reachable', async () => {
    const square = page.getByRole('button', {
      name: `${twoFailures} failing`,
      exact: true,
    });
    await square.click();

    const sheet = page.getByRole('dialog', { name: 'acme-labs/web' });
    await expect(sheet).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Deploy to Staging' }),
    ).toHaveCount(0);
    for (const name of ['Deploy to Staging', 'Deploy to Production']) {
      await expect(sheet.getByRole('button', { name })).toBeVisible();
    }

    await sheet.getByRole('button', { name: 'Deploy to Production' }).click();
    const modal = page.getByRole('dialog', { name: 'Deploy to Production' });
    await expect(modal).toContainText('Deploys are frozen until Monday');
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('its “Needs a look” line opens the same slide-out', async () => {
    const line = Ci.group('Needs a look').getByRole('button', {
      name: /acme-labs\/web · main/u,
    });
    await expect(line).toContainText('Deploy to Staging, Deploy to Production');
    await line.click();

    await expect(
      page.getByRole('dialog', { name: 'acme-labs/web' }),
    ).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Deploy to Staging' }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(line).toBeFocused();
  });
});

test.describe('the slide-out of a repository with two watched failures', () => {
  test.beforeEach(async () => {
    await Ci.scenario('ci-multi-failure');
    await page.goto('/github?tab=ci');
  });

  test('closes by its close button, restoring focus to the square', async () => {
    const square = page.getByRole('button', {
      name: `${twoFailures} failing`,
      exact: true,
    });
    await square.click();
    const sheet = page.getByRole('dialog', { name: 'acme-labs/web' });

    await sheet.getByRole('button', { name: 'Close' }).click();

    await expect(sheet).toBeHidden();
    await expect(square).toBeFocused();
  });

  test('closes by its scrim', async () => {
    const square = page.getByRole('button', {
      name: `${twoFailures} failing`,
      exact: true,
    });
    await square.click();
    const sheet = page.getByRole('dialog', { name: 'acme-labs/web' });
    await expect(sheet).toBeVisible();

    const box = await sheet.boundingBox();
    if (box === null) {
      throw new Error('The open sheet has a bounding box');
    }
    await page.mouse.click(box.x / 2, box.y + box.height / 2);

    await expect(sheet).toBeHidden();
    await expect(square).toBeFocused();
  });

  test('gets focus back on a check’s button when the modal opened from it closes', async () => {
    await page
      .getByRole('button', { name: `${twoFailures} failing`, exact: true })
      .click();
    const sheet = page.getByRole('dialog', { name: 'acme-labs/web' });
    const check = sheet.getByRole('button', { name: 'Deploy to Staging' });
    await check.click();
    const modal = page.getByRole('dialog', { name: 'Deploy to Staging' });
    await expect(modal).toContainText('Run #42');

    await page.keyboard.press('Escape');

    await expect(modal).toBeHidden();
    await expect(sheet).toBeVisible();
    await expect(check).toBeFocused();

    await check.click();
    await page
      .getByRole('dialog', { name: 'Deploy to Staging' })
      .getByRole('button', { name: 'Close' })
      .click();
    await expect(check).toBeFocused();
  });
});
