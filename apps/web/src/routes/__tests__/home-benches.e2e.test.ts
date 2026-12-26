import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ProgressDriver } from './support/home/progress-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { LinkStyle } from './support/layout/link-style.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** Home's Benches card, and the stubs that decide which benches and agents Mission Control reports. */
class BenchesCard {
  static region(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'Benches', exact: true });
  }

  static row(benchId: string): ReturnType<Page['locator']> {
    return BenchesCard.region().locator(`li[data-bench="${benchId}"]`);
  }

  static async scenario(
    name: 'seeded' | 'empty' | 'unreadable' | 'no-active-workspace',
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/benches/__stub/scenario?name=${name}`,
    );
  }

  static async report(name: 'busy' | 'harness-upgrade'): Promise<void> {
    await page.request.post(
      `${missionControl}/api/benches/__stub/report?name=${name}`,
    );
  }

  static async agents(
    name: 'empty' | 'on-benches' | 'unreadable' | 'no-active-workspace',
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/scenario?name=${name}`,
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

test('the Benches card lists each bench with its status, use and running agents, each linking to its page', async () => {
  await BenchesCard.scenario('seeded');
  await BenchesCard.agents('on-benches');
  await page.goto('/');

  const studio = BenchesCard.row('studio-mac');
  await expect(studio).toContainText('Studio Mac');
  await expect(studio).toContainText('Online');
  await expect(studio).toContainText(/CPU \d+%/u);
  await expect(studio).toContainText(/Memory \d+%/u);
  await expect(studio).toContainText(/Disk \d+%/u);
  await expect(studio).toContainText('2 agents');
  await expect(studio.getByRole('link')).toHaveAttribute(
    'href',
    '/benches/studio-mac',
  );

  const never = BenchesCard.row('new-bench');
  await expect(never).toContainText('Never reported');
  await expect(never).toContainText('No agents');
  await expect(never.getByRole('link')).toHaveAttribute(
    'href',
    '/benches/new-bench',
  );
  await expect(BenchesCard.region().getByRole('listitem')).toHaveCount(3);
  await expect(
    BenchesCard.region().getByRole('link', { name: 'See all' }),
  ).toHaveAttribute('href', '/benches');
  await LinkStyle.expectAppInk({
    page,
    link: BenchesCard.region().getByRole('link', { name: 'See all' }),
  });
});

test('an offline bench says so, with no use to show, and comes back online from a live report', async () => {
  await BenchesCard.scenario('seeded');
  await BenchesCard.agents('on-benches');
  await page.goto('/');
  await briefing.listening();

  const linux = BenchesCard.row('linux-box');
  await expect(linux).toContainText('Offline');
  await expect(linux).toContainText('CPU –');
  await expect(linux).toContainText('No agents');
  await page.evaluate(() => {
    Object.assign(window, { stayedOnHome: true });
  });

  await BenchesCard.report('harness-upgrade');
  await expect(linux).toContainText('Online');
  expect(await page.evaluate(() => 'stayedOnHome' in window)).toBe(true);
});

test('a live report changes a bench’s use on the card without a reload', async () => {
  await BenchesCard.scenario('seeded');
  await page.goto('/');
  await briefing.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnHome: true });
  });

  await BenchesCard.report('busy');
  await expect(BenchesCard.row('studio-mac')).toContainText('CPU 91%');
  expect(await page.evaluate(() => 'stayedOnHome' in window)).toBe(true);
});

test('when the agent sessions cannot be read no bench row claims an agent count', async () => {
  await BenchesCard.scenario('seeded');
  await BenchesCard.agents('unreadable');
  await page.goto('/');

  await expect(BenchesCard.row('studio-mac')).toContainText('Studio Mac');
  await expect(BenchesCard.region().getByRole('listitem')).toHaveCount(3);
  await expect(BenchesCard.region()).not.toContainText('No agents');
  await expect(BenchesCard.region()).not.toContainText(/\d+ agents?/u);
  await expect(
    BenchesCard.row('studio-mac').locator('.agents'),
  ).toHaveAttribute('title', 'Agent sessions didn’t load');
  await expect(
    page.getByRole('region', { name: 'Agents now', exact: true }),
  ).toContainText('didn’t load');
});

test('with no active workspace a bench row says so where its agent count would be', async () => {
  await BenchesCard.scenario('seeded');
  await BenchesCard.agents('no-active-workspace');
  await page.goto('/');

  const count = BenchesCard.row('studio-mac').locator('.agents');
  await expect(count).toHaveText('–');
  await expect(count).toHaveAttribute('title', 'No active workspace');
});

test('with no active workspace the Benches pages and Home’s card say so, not that benches didn’t load', async () => {
  await BenchesCard.scenario('no-active-workspace');
  const main = page.getByRole('main');

  for (const path of ['/benches', '/benches/studio-mac', '/settings/benches']) {
    await page.goto(path);
    await expect(main.getByRole('status')).toHaveText('No active workspace');
    await expect(main).not.toContainText(/didn’t (load|send)/u);
  }

  await page.goto('/');
  const card = BenchesCard.region();
  await expect(card.getByRole('status')).toHaveText('No active workspace');
  await expect(card).not.toContainText('didn’t load');
  await expect(page.getByText(/bench(es)? didn’t load/iu)).toHaveCount(0);

  await BenchesCard.scenario('seeded');
});

test('with no benches paired the card links to the pairing instructions', async () => {
  await BenchesCard.scenario('empty');
  await page.goto('/');

  const region = BenchesCard.region();
  await expect(region).toContainText('No benches are paired yet.');
  await expect(region.getByRole('listitem')).toHaveCount(0);
  await expect(
    region.getByRole('link', { name: 'See how to pair one' }),
  ).toHaveAttribute('href', '/settings/service-accounts');
});

test('when the benches cannot be read the card says so and links to Benches, without claiming none are paired', async () => {
  await BenchesCard.scenario('unreadable');
  await page.goto('/');

  const region = BenchesCard.region();
  await expect(region).toContainText('Benches didn’t load.');
  await expect(
    region.getByRole('link', { name: 'Open Benches' }),
  ).toHaveAttribute('href', '/benches');
  await expect(region).not.toContainText('No benches are paired yet.');
  await expect(region.getByRole('listitem')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Needs you' })).toBeVisible();
});

test('the Benches card holds at 390 px with no sideways scroll and 44 px targets', async () => {
  await BenchesCard.scenario('seeded');
  await BenchesCard.agents('on-benches');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(BenchesCard.row('studio-mac')).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const heights = await BenchesCard.region()
    .getByRole('link')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    );
  expect(heights.length).toBeGreaterThan(0);
  for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
  await page.setViewportSize({ width: 1280, height: 800 });
});
