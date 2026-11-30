import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The sprites a person sees on the Agents page and in the Needs you panel, and the stubs that decide what Mission Control says. */
class Sprites {
  static onAgents(sessionKeySuffix: string): ReturnType<Page['locator']> {
    return page.locator(
      `li.session[data-session-key$="${sessionKeySuffix}"] svg.sprite`,
    );
  }

  static inNeedsYou(): ReturnType<Page['locator']> {
    return page
      .getByRole('dialog', { name: 'Needs you' })
      .locator('li.item svg.sprite');
  }

  static async agents(scenario = 'several'): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/scenario?name=${scenario}`,
    );
    await page.goto('/agents');
    await briefing.listening();
  }

  static async change(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/change?name=${name}`,
    );
  }

  static async needsYou(scenario: string, item?: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=${scenario}`,
    );
    if (item !== undefined) {
      await page.request.post(
        `${missionControl}/api/needs-you/__stub/open?item=${item}`,
      );
    }
    await page.goto('/');
    await page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .click();
    await expect(page.getByRole('dialog', { name: 'Needs you' })).toBeVisible();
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
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the Agents page draws each session’s agent in the state its heartbeat gives and moves only working ones', async () => {
  await Sprites.agents();

  const working = Sprites.onAgents('session-cloud-live');
  await expect(working).toHaveAttribute('data-state', 'working');
  await expect(working).toHaveAttribute('data-family', 'invader');
  await expect(working).toHaveAttribute('data-hue', 'violet');
  await expect(working).toHaveAttribute('data-motion', 'on');
  await expect(working).toHaveAccessibleName(
    'Codex agent sprite for cloud-1, working',
  );

  const lost = Sprites.onAgents('session-cloud-lost');
  await expect(lost).toHaveAttribute('data-state', 'lost');
  await expect(lost).toHaveAttribute('data-motion', 'off');
  await expect(lost).toHaveCSS('filter', 'grayscale(1)');

  const asking = Sprites.onAgents('session-ask-1');
  await expect(asking).toHaveAttribute('data-state', 'needs-you');
  await expect(asking).toHaveAttribute('data-family', 'robot');
  await expect(asking.locator('rect.ring')).toHaveCount(1);
});

test('a live heartbeat changes a sprite’s state without a reload', async () => {
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });
  const cloud = Sprites.onAgents('session-cloud-live');

  await Sprites.change('session-lost');
  await expect(cloud).toHaveAttribute('data-state', 'lost');
  await Sprites.change('session-live-again');
  await expect(cloud).toHaveAttribute('data-state', 'working');

  expect(await page.evaluate(() => 'stayedOnThisPage' in window)).toBe(true);
});

test('reduced motion keeps every sprite still', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await Sprites.agents();

  await expect(page.locator('li.session svg.sprite').first()).toBeVisible();
  await expect(
    page.locator('li.session svg.sprite[data-motion="on"]'),
  ).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});

test('a Needs you item from an agent shows its ring, stays still, and a lost session shows greyscale', async () => {
  await Sprites.needsYou('one');

  const asked = Sprites.inNeedsYou().first();
  await expect(asked).toHaveAttribute('data-state', 'needs-you');
  await expect(asked).toHaveAttribute('data-hue', 'blue');
  await expect(asked).toHaveAttribute('data-motion', 'off');
  await expect(asked).toHaveAccessibleName(
    'Claude Code agent sprite for studio-hooks, needs you',
  );
  await page.keyboard.press('Escape');

  await Sprites.needsYou('empty', 'stopped');
  const stopped = Sprites.inNeedsYou();
  await expect(stopped).toHaveCount(1);
  await expect(stopped).toHaveAttribute('data-state', 'lost');
  await expect(stopped).toHaveCSS('filter', 'grayscale(1)');
  await page.keyboard.press('Escape');
});

test('an objective in Needs you has no sprite', async () => {
  await Sprites.needsYou('orphans');

  await expect(
    page.getByRole('dialog', { name: 'Needs you' }).locator('li.item'),
  ).toHaveCount(2);
  await expect(Sprites.inNeedsYou()).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('every Needs you pill lines up whether or not its row has a sprite', async () => {
  await Sprites.needsYou('one', 'orphan');
  await expect(Sprites.inNeedsYou()).toHaveCount(1);

  const pills = page
    .getByRole('dialog', { name: 'Needs you' })
    .locator('li.item .pill');
  const xs = await pills.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().x),
  );
  expect(xs).toHaveLength(2);
  expect(new Set(xs).size).toBe(1);
  await page.keyboard.press('Escape');
});

test('both surfaces hold at 390 px with the toggle still a 44 px target', async () => {
  await page.setViewportSize({ width: 390, height: 844 });

  await Sprites.agents();
  expect(await Sprites.overflow()).toBeLessThanOrEqual(0);
  const toggle = await page
    .getByRole('button', { name: /^Subagents of/u })
    .first()
    .boundingBox();
  expect(toggle?.width).toBeGreaterThanOrEqual(44);
  expect(toggle?.height).toBeGreaterThanOrEqual(44);

  await Sprites.needsYou('several');
  expect(await Sprites.overflow()).toBeLessThanOrEqual(0);
  const panel = await page
    .getByRole('dialog', { name: 'Needs you' })
    .boundingBox();
  expect((panel?.x ?? -1) + (panel?.width ?? 999)).toBeLessThanOrEqual(390);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
});
