import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

const reviewRequest = 'acme-labs/api/pull/405';
const myPullRequest = 'acme-labs/web/pull/90';
const collapsedKey = 'dash.pull-view.collapsed-panels';
const openedKey = 'dash.pull-view.opened-pulls';

class PullPage {
  static toggle(name: string): Locator {
    return page.getByRole('button', { name, exact: true });
  }

  static panel(name: string): Locator {
    return page.getByRole('region', { name, exact: true });
  }

  static async open(id: string): Promise<void> {
    await page.goto(`/github/pulls/${encodeURIComponent(id)}`);
    await page.waitForLoadState('networkidle');
  }

  static async remember(props: {
    collapsed: string[];
    opened: string[];
  }): Promise<void> {
    await page.evaluate(({ collapsed, opened }) => {
      localStorage.setItem(
        'dash.pull-view.collapsed-panels',
        JSON.stringify(collapsed),
      );
      localStorage.setItem(
        'dash.pull-view.opened-pulls',
        JSON.stringify(opened),
      );
    }, props);
  }

  static async forget(): Promise<void> {
    await page.evaluate(() => {
      localStorage.clear();
    });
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
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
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
  await page.goto('/github');
  await PullPage.forget();
});

test('the description is the first panel under the header and reads as formatted text', async () => {
  await PullPage.open(reviewRequest);

  const headings = page.getByRole('heading', { level: 2 });
  await expect(headings.first()).toHaveText('Description');
  const description = PullPage.panel('Description');
  await expect(description).toContainText(
    'Retires the nightly export job and keeps the CSV endpoint.',
  );
  await expect(description.locator('details summary')).toHaveText(
    'Rollout plan',
  );
  await expect(description.getByText('<p>')).toHaveCount(0);
});

test('a pull request with no description says so', async () => {
  await PullPage.open(myPullRequest);

  await expect(PullPage.panel('Description')).toContainText('No description.');
});

test('every panel collapses and expands by mouse and by keyboard', async () => {
  await PullPage.open(reviewRequest);

  for (const name of [
    'Description',
    'Linked ticket',
    'Checks',
    'Conversation',
    'Reviewers',
  ]) {
    const toggle = PullPage.toggle(name);
    const content = page.locator(
      `#${(await toggle.getAttribute('id')) ?? ''}-content`,
    );
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(content).toBeHidden();

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(content).toBeVisible();

    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
});

test('a collapsed panel stays collapsed on the next pull request', async () => {
  await PullPage.open(reviewRequest);
  await PullPage.toggle('Conversation').click();
  await expect(PullPage.toggle('Conversation')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await PullPage.open(myPullRequest);

  await expect(PullPage.toggle('Conversation')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(PullPage.toggle('Checks')).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  await PullPage.toggle('Conversation').click();
  await PullPage.open(reviewRequest);
  await expect(PullPage.toggle('Conversation')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});

test('the description opens expanded the first time a pull request is opened, even when it was collapsed before', async () => {
  await PullPage.remember({ collapsed: ['description'], opened: [] });

  await PullPage.open(reviewRequest);
  await expect(PullPage.toggle('Description')).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  await PullPage.open(reviewRequest);
  await expect(PullPage.toggle('Description')).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await PullPage.open(myPullRequest);
  await expect(PullPage.toggle('Description')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  const opened = await page.evaluate(
    (key) => localStorage.getItem(key),
    openedKey,
  );
  expect(opened).toContain(reviewRequest);
  expect(opened).toContain(myPullRequest);
  const collapsed = await page.evaluate(
    (key) => localStorage.getItem(key),
    collapsedKey,
  );
  expect(collapsed).toBe('["description"]');
});

test('opening a section inside a short description does not clip it behind Show all', async () => {
  await PullPage.open(reviewRequest);

  const description = PullPage.panel('Description');
  await expect(
    description.getByRole('button', { name: /Show all/u }),
  ).toHaveCount(0);

  await description.getByText('Rollout plan').click();

  await expect(description.getByText('Rollout step 24')).toBeVisible();
  await expect(
    description.getByRole('button', { name: /Show all/u }),
  ).toHaveCount(0);
});

test('at 390 px the panel headers are tap targets and nothing scrolls sideways, open or collapsed', async () => {
  await page.setViewportSize(phone);
  await PullPage.open(reviewRequest);

  for (const name of ['Description', 'Checks', 'Conversation']) {
    await TapTargets.expectTallEnough(PullPage.toggle(name));
  }
  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);

  for (const name of ['Description', 'Checks', 'Conversation', 'Reviewers']) {
    await PullPage.toggle(name).click();
  }

  await expect(PullPage.toggle('Conversation')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(await PullPage.overflow()).toBeLessThanOrEqual(0);
});

test('the page works when storage refuses every read and write', async () => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => structuredClone(() => undefined),
    });
  });
  await PullPage.open(reviewRequest);

  await expect(PullPage.toggle('Description')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(PullPage.panel('Description')).toContainText(
    'Retires the nightly export job',
  );
  await PullPage.toggle('Checks').click();
  await expect(PullPage.toggle('Checks')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await PullPage.toggle('Checks').click();
  await expect(PullPage.toggle('Checks')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});
