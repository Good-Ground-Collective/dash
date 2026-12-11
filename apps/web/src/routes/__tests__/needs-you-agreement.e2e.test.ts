import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ProgressDriver } from './support/home/progress-driver.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { BubbleCount } from './support/needs-you/bubble-count.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** One dataset: an agent question, a lost agent and a failing watched deploy, plus the stub's populated GitHub feed (four review requests and one of the viewer's own pull requests with failing checks). Only the question and the deploy need the person. */
const expectedCount = 2;

/** The Needs you rows each surface shows, read the way the person sees them. */
class Surfaces {
  static async open(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/open?item=${name}`,
    );
  }

  static homeRows(): ReturnType<Page['locator']> {
    return page
      .locator('section[aria-labelledby="needs-you-title"]')
      .locator('ul.rows > li');
  }

  static bubblePanel(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Needs you' });
  }

  static async openBubble(): Promise<void> {
    await page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .click();
    await expect(Surfaces.bubblePanel()).toBeVisible();
  }

  static async closeBubble(): Promise<void> {
    await page.keyboard.press('Escape');
    await expect(Surfaces.bubblePanel()).toBeHidden();
  }

  static async texts(rows: ReturnType<Page['locator']>): Promise<string[]> {
    const lines = await rows.allInnerTexts();
    return lines.map((text) => text.replace(/\s+/gu, ' ').trim());
  }

  static async expectEverySurfaceToShow(count: number): Promise<void> {
    await expect(Surfaces.homeRows()).toHaveCount(count);
    await expect(
      page.getByRole('button', { name: `Needs you, ${String(count)} waiting` }),
    ).toBeVisible();
    await page.goto('/agents');
    await briefing.listening();
    await expect(Surfaces.agentsTile().locator('dd')).toHaveText(String(count));
    await page.goto('/');
    await briefing.listening();
  }

  static agentsTile(): ReturnType<Page['locator']> {
    return page.locator('dl.stats .tile', { hasText: 'Need you' });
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
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/scenario?name=empty`,
  );
  await Surfaces.open('outbox');
  await Surfaces.open('stopped');
  await Surfaces.open('deploy');
});

test.afterEach(async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('Home and the bubble list the same two items for one dataset', async () => {
  await page.goto('/');
  await briefing.listening();

  await expect(Surfaces.homeRows()).toHaveCount(expectedCount);
  await expect(
    page.getByRole('button', {
      name: `Needs you, ${String(expectedCount)} waiting`,
    }),
  ).toBeVisible();

  const home = await Surfaces.texts(Surfaces.homeRows());
  await Surfaces.openBubble();
  const bubble = await Surfaces.texts(
    Surfaces.bubblePanel().locator('ul.items > li'),
  );
  await Surfaces.closeBubble();

  expect(bubble).toHaveLength(expectedCount);
  expect(bubble).toEqual(home);
  const shown = home.join('\n');
  expect(shown).toContain('Which outbox path should be the default?');
  expect(shown).toContain('Deploy to staging is failing in acme/lps-api');
  expect(shown).toContain('Open run #41 on main');
  expect(shown).not.toContain('Stopped responding');
  expect(shown).not.toContain('Rate-limit the public search endpoint');
  expect(shown).not.toContain('Show sync freshness on the dashboard');
});

test('the Agents tile shows the same count as the bubble and Home', async () => {
  await page.goto('/agents');
  await briefing.listening();

  const bubble = await BubbleCount.read(page);
  expect(bubble).toBe(String(expectedCount));
  await expect(Surfaces.agentsTile().locator('dd')).toHaveText(bubble);
});

test('the failing deploy links to its run on GitHub', async () => {
  await page.goto('/');
  await briefing.listening();

  const deploy = Surfaces.homeRows().filter({ hasText: 'Deploy to staging' });

  await expect(deploy).toContainText('Major break');
  await expect(
    deploy.getByRole('link', { name: 'Open run #41 on main' }),
  ).toHaveAttribute('href', 'https://github.com/acme/lps-api/actions/runs/41');
});

test('the deploy leaves Needs you on every surface once its workflow passes', async () => {
  await page.goto('/');
  await briefing.listening();
  await expect(Surfaces.homeRows()).toHaveCount(expectedCount);

  await page.request.post(
    `${missionControl}/api/needs-you/__stub/resolve?item=deploy`,
  );

  await Surfaces.expectEverySurfaceToShow(expectedCount - 1);
  await Surfaces.open('deploy');
  await Surfaces.expectEverySurfaceToShow(expectedCount);
});

test('the lost agent stays on the Agents page, counted as lost and not as needing you, with Dismiss', async () => {
  await page.goto('/agents');
  await briefing.listening();

  const lost = page.locator('li.session[data-liveness="lost"]');
  await expect(lost).toHaveCount(1);
  await expect(lost.locator('.state')).toContainText('Lost');
  await expect(
    page.locator('dl.stats .tile', { hasText: 'Stale or lost' }).locator('dd'),
  ).toHaveText('1');
  await expect(Surfaces.agentsTile().locator('dd')).toHaveText(
    String(expectedCount),
  );
  await expect(lost.getByRole('button', { name: 'Dismiss' })).toHaveCount(1);
});

test('a failed dismissal leaves the lost agent’s Dismiss in place and says so', async () => {
  await page.goto('/agents');
  await briefing.listening();
  const lost = page.locator('li.session[data-liveness="lost"]');
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/fail-dismiss`,
  );

  await lost.getByRole('button', { name: 'Dismiss' }).click();

  await expect(lost.getByRole('alert')).toContainText('Couldn’t dismiss');
  await expect(lost.getByRole('button', { name: 'Dismiss' })).toHaveCount(1);
});

test('dismissing the lost agent clears its button, leaves it lost on the Agents page, and changes no count', async () => {
  await page.goto('/agents');
  await briefing.listening();
  const lost = page.locator('li.session[data-liveness="lost"]');

  await lost.getByRole('button', { name: 'Dismiss' }).click();

  await expect(lost.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
  await expect(lost).toHaveCount(1);
  await page.goto('/');
  await briefing.listening();
  await Surfaces.expectEverySurfaceToShow(expectedCount);
  await page.goto('/agents');
  await briefing.listening();
  await page.reload();
  await briefing.listening();
  await expect(lost.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
});

test('only the agent request row carries Dismiss, and the lost agent and the failing deploy bring none', async () => {
  await page.goto('/');
  await briefing.listening();
  await Surfaces.openBubble();

  const rows = Surfaces.bubblePanel().locator('ul.items > li');
  const dismiss = Surfaces.bubblePanel().getByRole('button', {
    name: 'Dismiss',
  });
  const request = rows.filter({
    hasText: 'Which outbox path should be the default?',
  });
  const deploy = rows.filter({ hasText: 'Deploy to staging' });

  await expect(rows).toHaveCount(expectedCount);
  await expect(dismiss).toHaveCount(1);
  await expect(request.getByRole('button', { name: 'Dismiss' })).toHaveCount(1);
  await expect(deploy.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
  await expect(Surfaces.bubblePanel()).not.toContainText('Stopped responding');
  await Surfaces.closeBubble();
});

for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const) {
  test(`${viewport.name}: an agent question on Home lines up with the card, reads as plain text and keeps one action`, async () => {
    await Surfaces.open('options');
    await page.setViewportSize(viewport);
    await page.goto('/');

    const row = Surfaces.homeRows().filter({ hasText: 'Options:' });
    await expect(row).toContainText('Options: 1.1.0 · 2.0.0');
    await expect(row.getByRole('list')).toHaveCount(0);

    const card = await row.boundingBox();
    const sprite = await row.locator('svg').first().boundingBox();
    const inline = await row.evaluate((node) =>
      Number.parseFloat(getComputedStyle(node).paddingLeft),
    );
    expect(inline).toBeGreaterThan(0);
    expect((sprite?.x ?? 0) - (card?.x ?? 0)).toBeGreaterThanOrEqual(inline);

    const meta = row.locator('.meta');
    const families = await meta
      .locator('span:not([aria-hidden]), time, a')
      .evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).fontFamily),
      );
    expect(new Set(families).size).toBe(1);

    const link = row.getByRole('link', { name: 'Go to session' });
    await expect(link).toBeVisible();
    const target = await link.evaluate((node) => {
      const after = getComputedStyle(node, '::after');
      return Number.parseFloat(after.height);
    });
    expect(target).toBeGreaterThanOrEqual(44);
  });
}
