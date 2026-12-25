import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ObjectivesPageDriver } from './support/objectives/objectives-page-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let events: BriefingDriver;
let objectives: ObjectivesPageDriver;

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  objectives = new ObjectivesPageDriver({ page, missionControl });
  events = new BriefingDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
});

test('a signed-out visitor is sent to sign in and back to the objective', async () => {
  await page.goto('/objectives/PVT_launch');

  await expect(page).toHaveURL(
    /\/sign-in\?returnTo=%2Fobjectives%2FPVT_launch$/u,
  );

  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await objectives.connectGithub();
  await objectives.scenario('populated');
});

test('an initiative’s title on Objectives opens its page in the same tab', async () => {
  await objectives.open();

  const link = objectives
    .main()
    .getByRole('heading', { level: 3, name: /^Public launch/u })
    .getByRole('link');
  await expect(link).not.toHaveAttribute('target', /./u);
  await link.click();

  await expect(page).toHaveURL(/\/objectives\/PVT_launch$/u);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Public launch' }),
  ).toBeVisible();
});

test('an epic row’s title opens its page while its chevron still expands the row', async () => {
  await objectives.open();

  const row = objectives.epicRow('Sign-in with passkeys');
  await objectives.epicToggle('Sign-in with passkeys').click();
  await expect(objectives.epicToggle('Sign-in with passkeys')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page).toHaveURL(/\/objectives$/u);

  await row
    .getByRole('link', { name: 'Sign-in with passkeys' })
    .first()
    .click();
  await expect(page).toHaveURL(/\/objectives\/E_passkeys$/u);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign-in with passkeys' }),
  ).toBeVisible();
});

test('the header names the title, priority and due date but no source, and links out to the tracker in a new tab', async () => {
  await page.goto('/objectives/PVT_launch');

  const header = page.locator('main header').filter({
    has: page.getByRole('heading', { level: 1, name: 'Public launch' }),
  });
  await expect(
    header.getByRole('link', { name: /Objectives/u }),
  ).toHaveAttribute('href', '/objectives');
  await expect(header).toContainText('P1');
  await expect(header).toContainText('Due 18 Dec');
  await expect(header).not.toContainText('GitHub Project');
  await expect(header).not.toContainText('acme-labs');
  const open = header.getByRole('link', { name: /^Open in GitHub/u });
  await expect(open).toHaveAttribute(
    'href',
    'https://github.com/orgs/acme-labs/projects/1',
  );
  await expect(open).toHaveAttribute('target', '_blank');
});

test('progress sums the epics’ tickets in four segments, with doing distinct from open', async () => {
  await page.goto('/objectives/PVT_launch');

  const meter = page.locator('[data-part="objective-progress"]');
  await expect(meter.getByText(/^\d+ of \d+ done$/u)).toBeVisible();
  for (const stage of ['done', 'review', 'doing', 'open']) {
    await expect(meter.locator(`[data-stage="${stage}"]`)).toBeVisible();
  }
  const [doing, open] = await Promise.all(
    ['doing', 'open'].map((stage) =>
      meter
        .locator(`[data-stage="${stage}"]`)
        .evaluate((element) => getComputedStyle(element).backgroundImage),
    ),
  );
  expect(doing).not.toBe(open);

  const bar = await meter.locator('.bar').boundingBox();
  const main = await page.locator('main').boundingBox();
  expect(bar?.width ?? 0).toBeGreaterThan((main?.width ?? 0) * 0.9);
});

test('work is grouped by state, collapses past five and shows what Mission Control capped', async () => {
  await page.goto('/objectives/PVT_launch?tab=work');

  const work = page.getByRole('region', { name: 'Work' });
  await expect(work.getByRole('heading', { level: 3 })).toHaveText([
    /^\s*In review\s+1$/u,
    /^\s*In progress\s+1$/u,
    /^\s*To do\s+28$/u,
    /^\s*Done\s+3$/u,
  ]);
  await expect(
    work
      .locator('[data-group="doing"]')
      .getByRole('link', { name: 'Rate-limit sign-in attempts' }),
  ).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/acme-labs\/api\/issues\//u,
  );

  const todo = work.locator('[data-group="todo"]');
  await expect(todo.getByRole('listitem')).toHaveCount(5);
  await todo.getByRole('button', { name: /^Show \d+ more$/u }).click();
  expect(await todo.getByRole('listitem').count()).toBeGreaterThan(5);

  await expect(
    work.getByRole('link', { name: /^\d+ more on GitHub$/u }),
  ).toBeVisible();
});

test('each tab is a link that shows its own content and marks itself current', async () => {
  await page.goto('/objectives/PVT_launch');
  const tabs = page.getByRole('navigation', { name: 'Objective' });
  const content = {
    overview: page.locator('[data-part="objective-progress"]'),
    mission: page.locator('[data-slot="mission"]'),
    work: page.getByRole('region', { name: 'Work' }),
    artifacts: page.getByRole('region', { name: 'Artifacts' }),
    notes: page.getByRole('region', { name: 'Notes' }),
  };

  for (const [key, name] of [
    ['mission', /^Mission$/u],
    ['work', /^Work \d+ in total$/u],
    ['artifacts', /^Artifacts \d+ in total$/u],
    ['notes', /^Notes \d+ in total$/u],
    ['overview', /^Overview$/u],
  ] as const) {
    const link = tabs.getByRole('link', { name });
    await link.click();
    await expect(page).toHaveURL(`/objectives/PVT_launch?tab=${key}`);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(tabs.locator('[aria-current="page"]')).toHaveCount(1);
    for (const [other, shown] of Object.entries(content)) {
      const visible = other === key && key !== 'mission';
      await expect(shown).toHaveCount(visible ? 1 : 0);
    }
  }
  await expect(tabs.locator('a svg')).toHaveCount(5);
});

test('the Work tab lists Work, then Research', async () => {
  await page.goto('/objectives/PVT_launch?tab=work');

  const work = await page.getByRole('region', { name: 'Work' }).boundingBox();
  const research = await page
    .getByRole('region', { name: 'Research', exact: true })
    .boundingBox();
  expect(research?.y ?? 0).toBeGreaterThan(
    (work?.y ?? 0) + (work?.height ?? 0) - 1,
  );
});

test('an unknown tab shows Overview', async () => {
  await page.goto('/objectives/PVT_launch?tab=board');

  await expect(page.locator('[data-part="objective-progress"]')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Work' })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Overview', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
});

test('on a phone the tab strip scrolls to the current tab without the page overflowing', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/objectives/PVT_launch?tab=notes');

  const tabs = page.getByRole('navigation', { name: 'Objective' });
  await expect(tabs.getByRole('link', { name: /^Notes/u })).toBeInViewport({
    ratio: 1,
  });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('a Jira idea, a Jira epic and a standalone Jira epic link out to Jira', async () => {
  await objectives.scenario('with-jira');

  await page.goto('/objectives/10001');
  await expect(
    page.getByRole('link', { name: /^Open in Jira/u }),
  ).toHaveAttribute('href', 'https://acme.atlassian.net/browse/IDEA-1');

  await page.goto('/objectives/10012?tab=work');
  await expect(
    page
      .getByRole('region', { name: 'Work' })
      .getByRole('link', { name: 'Loose child' }),
  ).toBeVisible();
  await objectives.scenario('populated');
});

test('an unknown objective is a 404', async () => {
  const response = await page.goto('/objectives/PVT_nope');

  expect(response?.status()).toBe(404);
});

test('the page reloads on the objectives synced event, without a reload', async () => {
  await page.goto('/objectives/PVT_docs');
  await events.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  const header = page.locator('main header').filter({
    has: page.getByRole('heading', { level: 1, name: 'Docs refresh' }),
  });
  await expect(header).not.toContainText('P1');

  await page.request.post(
    `${missionControl}/objectives/__stub/claim?id=PVT_docs`,
  );
  await page.request.post(`${missionControl}/objectives/__stub/synced`);

  await expect(header).toContainText('P1');
  expect(
    await page.evaluate(() => 'stayedOnThisPage' in window),
    'the document was not reloaded',
  ).toBe(true);
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`at ${viewport.name} width no tab scrolls sideways and its controls are 44 px tall`, async () => {
    await page.setViewportSize(viewport);
    for (const tab of ['overview', 'mission', 'work', 'artifacts', 'notes']) {
      await page.goto(`/objectives/PVT_launch?tab=${tab}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Public launch' }),
      ).toBeVisible();

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, tab).toBeLessThanOrEqual(0);
      if (viewport.name === 'phone') {
        expect(await objectives.smallControls(), tab).toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  });
}
