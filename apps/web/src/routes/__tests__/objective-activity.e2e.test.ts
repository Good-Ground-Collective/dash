import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from './support/live/needs-you/question-stack-driver.ts';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ActivityDriver } from './support/objectives/activity/activity-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let events: BriefingDriver;
let objectives: ObjectivesPageDriver;
let activity: ActivityDriver;
let stack: QuestionStackDriver;

const emptyState =
  'None yet. When an agent working on this objective’s tickets publishes one, it shows here with its comments.';
const waitingText = 'Which layout should the Benches page use for sessions?';
const mockupsQuestion =
  '/questions/c0000000-0000-4000-8000-000000000032?artifact=d0000000-0000-4000-8000-000000000031';
const controls =
  '[data-part="objective-artifacts"] a, [data-part="objective-artifacts"] button, [data-group="waiting"] a, [data-group="waiting"] button';

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  events = new BriefingDriver({ page, missionControl });
  activity = new ActivityDriver({ page, missionControl });
  stack = new QuestionStackDriver({ page, missionControl, briefing: events });
  objectives = new ObjectivesPageDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test.afterEach(async () => {
  await activity.pick('none');
  await page.setViewportSize(desktop);
});

test('the Artifacts section counts its artifacts and open comments and lists each with its thumbnail, agent, ticket, version and comment pill', async () => {
  await activity.pick('published');
  await page.goto('/objectives/PVT_launch?tab=artifacts');

  const artifacts = page.getByRole('region', { name: /^Artifacts/u });
  await expect(artifacts.getByRole('heading', { level: 2 })).toHaveText(
    /^\s*Artifacts\s+3 · 3 open comments\s*$/u,
  );
  await expect(artifacts).not.toContainText(emptyState);
  const first = artifacts.locator('li').first();
  await expect(first).toContainText('Sessions list mockups');
  await expect(first.locator('[data-part="artifact-meta"]')).toHaveText(
    'otter · acme-labs/api#41 · v3',
  );
  await expect(first.locator('[data-part="artifact-comments"]')).toHaveText(
    '2 open',
  );
  await expect(
    artifacts.locator('li').nth(1).locator('[data-part="artifact-comments"]'),
  ).toHaveText('None open');
  await expect(first.locator('img')).toHaveJSProperty('complete', true);
});

test('an objective with no artifacts keeps the empty state', async () => {
  await page.goto('/objectives/PVT_launch?tab=artifacts');

  await expect(page.getByRole('region', { name: 'Artifacts' })).toContainText(
    emptyState,
  );
});

test('on a desktop an artifact attached to a question opens Studio, and one attached to none opens its artifact page', async () => {
  await activity.pick('published');
  await stack.post('scenario?name=mockups');
  await page.goto('/objectives/PVT_launch?tab=artifacts');

  const artifacts = page.getByRole('region', { name: /^Artifacts/u });
  const link = artifacts.getByRole('link', { name: /Sessions list mockups/u });
  await expect(link).toHaveAttribute('href', mockupsQuestion);
  await expect(
    artifacts.locator('li').nth(2).getByRole('link'),
  ).toHaveAttribute('href', '/artifacts/e0000000-0000-4000-8000-000000000003');

  await link.click();

  await expect(page).toHaveURL(
    new RegExp(`${mockupsQuestion.replace('?', '\\?')}$`, 'u'),
  );
});

test('on a phone an artifact opens the sheet over the page instead of leaving it', async () => {
  await activity.pick('published');
  await stack.post('scenario?name=mockups');
  await page.setViewportSize(phone);
  await page.goto('/objectives/PVT_launch?tab=artifacts');
  await events.listening();

  await page
    .getByRole('region', { name: /^Artifacts/u })
    .getByRole('link', { name: /Sessions list mockups/u })
    .click();

  await expect(page.getByRole('dialog', { name: /^Sheet: / })).toBeVisible();
  await expect(page).toHaveURL(/\/objectives\/PVT_launch\?tab=artifacts$/u);
});

test('on a desktop an artifact made only for the wide width still links to Studio', async () => {
  await activity.pick('published');
  await page.goto('/objectives/PVT_launch?tab=artifacts');

  const artifacts = page.getByRole('region', { name: /^Artifacts/u });
  await expect(
    artifacts.getByRole('link', { name: /Passkey prompt states/u }),
  ).toHaveAttribute('href', /^\/questions\//u);
  await expect(
    artifacts.getByRole('button', { name: 'Open on desktop' }),
  ).toHaveCount(0);
});

test('on a phone an artifact made only for the wide width offers Open on desktop and does not open the sheet, while a compact one still does', async () => {
  await activity.pick('published');
  await stack.post('scenario?name=mockups');
  await page.setViewportSize(phone);
  await page.goto('/objectives/PVT_launch?tab=artifacts');
  await events.listening();
  const artifacts = page.getByRole('region', { name: /^Artifacts/u });
  const wide = artifacts.locator('li', { hasText: 'Passkey prompt states' });

  await expect(wide.getByRole('link')).toHaveCount(0);
  await expect(wide.locator('[data-part="artifact-wide-only"]')).toBeVisible();
  await wide.getByRole('button', { name: 'Open on desktop' }).click();
  await expect(page.getByRole('dialog', { name: /^Sheet: / })).toHaveCount(0);
  await expect(page).toHaveURL(/\/objectives\/PVT_launch\?tab=artifacts$/u);

  await artifacts.getByRole('link', { name: /Sessions list mockups/u }).click();
  await expect(page.getByRole('dialog', { name: /^Sheet: / })).toBeVisible();
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  test(`at ${viewport.name} width Waiting on you comes first, and Answer opens the card stack on that question`, async () => {
    await activity.pick('published');
    await stack.post('scenario?name=asks');
    await page.setViewportSize(viewport.size);
    await page.goto('/objectives/PVT_launch?tab=work');
    await events.listening();

    const work = page.getByRole('region', { name: 'Work' });
    await expect(work.getByRole('heading', { level: 3 }).first()).toHaveText(
      /^\s*Waiting on you\s+1\s*$/u,
    );
    const waiting = work.locator('[data-group="waiting"]');
    await expect(waiting).toContainText(waitingText);
    await expect(waiting).toContainText('otter');
    await expect(
      waiting.getByRole('link', { name: 'acme-labs/api#41' }),
    ).toHaveAttribute('href', 'https://github.com/acme-labs/api/issues/41');

    await waiting.getByRole('button', { name: 'Answer' }).click();

    await expect(stack.dialog()).toBeVisible();
    await expect(stack.dialog()).toContainText(waitingText);
  });

  test(`at ${viewport.name} width Answer opens the card of its own question when another question shares the item`, async () => {
    await activity.pick('shared-item');
    await stack.post('scenario?name=many-asks');
    await page.setViewportSize(viewport.size);
    await page.goto('/objectives/PVT_launch?tab=work');
    await events.listening();

    await page
      .locator('[data-group="waiting"]')
      .getByRole('button', { name: 'Answer' })
      .click();

    await expect(stack.dialog()).toBeVisible();
    await expect(stack.dialog()).toContainText(waitingText);
    await expect(stack.counter()).toHaveText(/2 of 2/u);
  });

  test(`at ${viewport.name} width the page does not scroll sideways and every control is 44 px tall`, async () => {
    await activity.pick('published');
    await page.setViewportSize(viewport.size);
    await page.goto('/objectives/PVT_launch?tab=work');
    await expect(page.locator('[data-group="waiting"]')).toBeVisible();

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(await objectives.smallControls(controls)).toEqual([]);
  });
}

test('without a waiting question the group is not there', async () => {
  await page.goto('/objectives/PVT_launch?tab=work');

  await expect(page.getByRole('region', { name: 'Work' })).toBeVisible();
  await expect(page.locator('[data-group="waiting"]')).toHaveCount(0);
});

test('a comment change on an artifact refreshes the section without a reload', async () => {
  await activity.pick('published');
  await page.goto('/objectives/PVT_launch?tab=artifacts');
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  const heading = page
    .getByRole('region', { name: /^Artifacts/u })
    .getByRole('heading', { level: 2 });
  await expect(heading).toContainText('3 · 3 open comments');

  await activity.pick('commented');
  await activity.commentsChanged();

  await expect(heading).toContainText('3 · 5 open comments');
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
});

test('a new question in Needs you refreshes the waiting group without a reload', async () => {
  await activity.pick('published');
  await page.goto('/objectives/PVT_launch?tab=work');
  await events.listening();
  const waiting = page.locator('[data-group="waiting"]');
  await expect(waiting.getByRole('listitem')).toHaveCount(1);

  await activity.pick('asked-more');
  await stack.post('open?item=ask-banner');

  await expect(waiting.getByRole('listitem')).toHaveCount(2);
});

test('a question closed while its Needs you item stays open refreshes the waiting group without a reload', async () => {
  await activity.pick('asked-more');
  await page.goto('/objectives/PVT_launch?tab=work');
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  const waiting = page.locator('[data-group="waiting"]');
  await expect(waiting.getByRole('listitem')).toHaveCount(2);

  await activity.pick('published');
  await activity.questionClosed();

  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
});
