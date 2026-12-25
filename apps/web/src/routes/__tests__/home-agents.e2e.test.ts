import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ProgressDriver } from './support/home/progress-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** Agents now, and the stub that decides which sessions Mission Control reports. */
class Agents {
  static region(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'Agents now', exact: true });
  }

  static row(sessionId: string): ReturnType<Page['locator']> {
    return Agents.region().locator(`li[data-session-key$="${sessionId}"]`);
  }

  static sprite(sessionId: string): ReturnType<Page['locator']> {
    return Agents.row(sessionId).locator('svg.sprite');
  }

  static async scenario(
    name: 'empty' | 'several' | 'ended' | 'unreadable' | 'no-active-workspace',
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/scenario?name=${name}`,
    );
  }

  static async change(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/change?name=${name}`,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  const progress = new ProgressDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await progress.addPasskey('this-computer');
  await progress.connectGitHub();
  await progress.objectives('populated');
  await progress.feed('populated');
});

test('Agents now says no agents are active and links to the Agents page when none have reported', async () => {
  await Agents.scenario('empty');
  await page.goto('/');

  const region = Agents.region();
  await expect(region).toContainText('No agents are active.');
  await expect(region.getByRole('listitem')).toHaveCount(0);
  await expect(
    region.getByRole('link', { name: 'Open Agents' }),
  ).toHaveAttribute('href', '/agents');
});

test('Agents now says no agents are active when every reported session has ended', async () => {
  await Agents.scenario('ended');
  await page.goto('/');

  const region = Agents.region();
  await expect(region).toContainText('No agents are active.');
  await expect(region.getByRole('listitem')).toHaveCount(0);
  await expect(
    region.getByRole('link', { name: 'Open Agents' }),
  ).toHaveAttribute('href', '/agents');
});

test('Agents now says the sessions did not load, without an empty state or rows, when the read fails', async () => {
  await Agents.scenario('unreadable');
  await page.goto('/');

  const region = Agents.region();
  await expect(region).toContainText('Agent sessions didn’t load.');
  await expect(
    region.getByRole('link', { name: 'Open Agents' }),
  ).toHaveAttribute('href', '/agents');
  await expect(region).not.toContainText('No agents are active.');
  await expect(region.getByRole('listitem')).toHaveCount(0);
});

test('Agents now says there is no active workspace, not that the read failed', async () => {
  await Agents.scenario('no-active-workspace');
  await page.goto('/');

  const region = Agents.region();
  await expect(region).toContainText('No active workspace.');
  await expect(region).not.toContainText('didn’t load');
  await expect(region.getByRole('listitem')).toHaveCount(0);
});

test('Agents now adopts the sessions Home reloads after a failed first read', async () => {
  await Agents.scenario('several');
  await page.request.post(`${missionControl}/objectives/__stub/synced`);

  await expect(Agents.region().getByRole('listitem')).toHaveCount(5);
  await expect(Agents.region()).not.toContainText(
    'Agent sessions didn’t load.',
  );
});

test('Agents now lists the sessions with a still sprite, one state chip and a link to the row on the Agents page, capped with See all', async () => {
  await Agents.scenario('several');
  await page.goto('/');
  await briefing.listening();

  const region = Agents.region();
  await expect(region.getByRole('listitem')).toHaveCount(5);

  const working = Agents.sprite('session-cloud-live');
  await expect(working).toHaveAttribute('data-state', 'working');
  await expect(working).toHaveAttribute('data-motion', 'off');
  await expect(Agents.sprite('session-ask-1')).toHaveAttribute(
    'data-state',
    'needs-you',
  );
  await expect(Agents.row('session-ask-1').locator('rect.ring')).toHaveCount(1);
  await expect(
    region.locator('svg.sprite:not([data-motion="off"])'),
  ).toHaveCount(0);
  await expect(Agents.row('session-cloud-live').locator('.pill')).toHaveCount(
    1,
  );
  await expect(
    Agents.row('session-cloud-live').getByRole('link'),
  ).toHaveAttribute(
    'href',
    /^\/agents\?reportedBy=[^&]+&session=session-cloud-live$/u,
  );
  await expect(region.getByRole('link', { name: 'See all' })).toHaveAttribute(
    'href',
    '/agents',
  );
  await expect(
    region.locator('li[data-session-key$="session-markup-1"]'),
  ).toHaveCount(0);
});

test('Agents now tells sessions from the same bench and harness apart by where they work and when they started', async () => {
  const details = await Agents.region()
    .locator('li[data-session-key*="session-cloud-"] .detail')
    .allTextContents();

  expect(details).toHaveLength(3);
  expect(
    details.some((text) => text.includes('agentic-standards · main')),
  ).toBe(true);
  for (const text of details) expect(text).toMatch(/started /u);
  expect(new Set(details).size).toBe(3);
});

test('a live heartbeat changes a sprite on Agents now without a reload', async () => {
  await page.evaluate(() => {
    Object.assign(window, { stayedOnHome: true });
  });
  const sprite = Agents.sprite('session-cloud-live');

  await Agents.change('session-lost');
  await expect(sprite).toHaveAttribute('data-state', 'lost');
  await expect(sprite).toHaveCSS('filter', 'grayscale(1)');
  await Agents.change('session-live-again');
  await expect(sprite).toHaveAttribute('data-state', 'working');

  expect(await page.evaluate(() => 'stayedOnHome' in window)).toBe(true);
});

test('Agents now holds at 390 px with no sideways scroll and 44 px targets', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(Agents.region().getByRole('listitem').first()).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const heights = await Agents.region()
    .getByRole('link')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    );
  expect(heights.length).toBeGreaterThan(0);
  for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
});
