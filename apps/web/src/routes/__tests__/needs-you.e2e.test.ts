import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { Palette } from './support/needs-you/palette.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The Needs you bubble and its panel as the person sees them, and the stub's control over what Mission Control says. */
class Bubble {
  static button(count: number): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: `Needs you, ${count} waiting` });
  }

  static panel(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Needs you' });
  }

  static announcement(): ReturnType<Page['locator']> {
    return page.locator('.needs-you [aria-live="polite"]');
  }

  static rows(): ReturnType<Page['locator']> {
    return Bubble.panel().locator('li.item');
  }

  static async open(): Promise<void> {
    await page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .click();
    await expect(Bubble.panel()).toBeVisible();
  }

  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=${name}`,
    );
  }

  static async opened(item: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/open?item=${item}`,
    );
  }

  static async resolved(item: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/resolve?item=${item}`,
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

test('an empty list keeps the empty state', async () => {
  await Bubble.scenario('empty');
  await page.goto('/');

  await expect(Bubble.button(0)).toBeVisible();
  await expect(Bubble.announcement()).toHaveText('');
  await Bubble.open();
  await expect(page.getByText('Nothing needs you right now.')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('an item appears when Mission Control opens it and goes when it resolves, without a reload', async () => {
  await page.goto('/');
  await briefing.listening();
  await page.evaluate(() => {
    Object.assign(window, { stayedOnThisPage: true });
  });

  await Bubble.opened('outbox');
  await expect(Bubble.button(1)).toBeVisible();
  await expect(Bubble.announcement()).toHaveText('1 waiting');
  await Bubble.open();
  await expect(Bubble.rows()).toHaveCount(1);
  await expect(Bubble.rows().first()).toContainText(
    'Which outbox path should be the default?',
  );
  await expect(Bubble.rows().first()).toContainText('Question');
  await expect(Bubble.rows().first()).toContainText('hooks-builder');
  await expect(Bubble.rows().first()).toContainText(
    'claude-code on studio-mini',
  );
  await expect(Bubble.rows().first()).toContainText('just now');

  await Bubble.opened('options');
  await expect(Bubble.button(2)).toBeVisible();
  await expect(Bubble.rows()).toHaveCount(2);
  await expect(Bubble.rows().first()).toContainText(
    'Ship the standards package as 1.1.0 or 2.0.0?',
  );
  await expect(
    Bubble.rows().first().getByRole('list', { name: 'Options' }),
  ).toContainText('1.1.0');
  await expect(Bubble.rows().first()).toContainText('codex on cloud-1');

  await Bubble.resolved('outbox');
  await expect(Bubble.button(1)).toBeVisible();
  await expect(Bubble.rows()).toHaveCount(1);
  await Bubble.resolved('options');
  await expect(Bubble.button(0)).toBeVisible();
  await expect(page.getByText('Nothing needs you right now.')).toBeVisible();

  expect(await page.evaluate(() => 'stayedOnThisPage' in window)).toBe(true);
  await page.keyboard.press('Escape');
});

test('the count is right on first paint and matches the list', async () => {
  await Bubble.scenario('several');
  const html = await (await page.context().request.get('/')).text();
  expect(html).toContain('aria-label="Needs you, 4 waiting"');

  await page.goto('/');
  await expect(Bubble.button(4)).toBeVisible();
  await Bubble.open();
  await expect(Bubble.rows()).toHaveCount(4);
  await page.keyboard.press('Escape');
});

test('a link with needsYou=open opens the panel with its items, and a plain page leaves it closed', async () => {
  await Bubble.scenario('several');

  await page.goto('/?needsYou=open');

  await expect(Bubble.panel()).toBeVisible();
  await expect(Bubble.rows()).toHaveCount(4);

  await page.goto('/');

  await expect(Bubble.button(4)).toBeVisible();
  await expect(Bubble.panel()).toBeHidden();
});

test('agent-provided text shows as plain text', async () => {
  await page.goto('/');
  await Bubble.open();

  await expect(
    Bubble.panel().getByText('<img src=x onerror=alert(1)> Run the migration?'),
  ).toBeVisible();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await expect(Bubble.panel()).toContainText('An agent is waiting for you');
  await expect(Bubble.panel()).toContainText('claude-code on studio-mini');
  await expect(Bubble.panel()).toContainText('Unknown bench');
  await page.keyboard.press('Escape');
});

test('an orphaned objective reads as no longer in your trackers and links to the objectives panel', async () => {
  await Bubble.scenario('orphans');
  await page.goto('/');
  await Bubble.open();

  await expect(Bubble.rows()).toHaveCount(2);
  await expect(Bubble.rows().nth(0)).toContainText(
    'No longer in your trackers: Old roadmap',
  );
  await expect(Bubble.rows().nth(1)).toContainText(
    'No longer in your trackers: an objective',
  );
  await expect(
    Bubble.rows().nth(0).getByRole('link', { name: 'Go to objective' }),
  ).toHaveAttribute('href', '/#orphan-PVT_gone');
  await expect(
    Bubble.rows().nth(1).getByRole('link', { name: 'Go to objective' }),
  ).toHaveAttribute('href', '/#orphan-PVT_lost');
  await page.keyboard.press('Escape');
});

test('the list catches up after the connection drops and events were missed', async () => {
  await Bubble.scenario('empty');
  await page.goto('/');
  await briefing.listening();
  await expect(Bubble.button(0)).toBeVisible();

  await Bubble.scenario('several');
  await briefing.control('drop');

  await expect(Bubble.button(4)).toBeVisible();
});

test('the panel fits a phone and keeps the bubble in view', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await Bubble.open();

  const panel = await Bubble.panel().boundingBox();
  expect(panel?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((panel?.x ?? 0) + (panel?.width ?? 999)).toBeLessThanOrEqual(390);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the open panel paints above the PR card and its stretched row links', async () => {
  await Bubble.scenario('several');
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await Bubble.open();

  const probe = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>('[role="dialog"]');
    const wrapper = panel?.parentElement;
    if (!panel || !wrapper) return { link: false, covered: false };
    const links = [
      ...document.querySelectorAll<HTMLElement>('main .title-link'),
    ];
    for (const link of links) {
      link.scrollIntoView({ block: 'center' });
      const box = panel.getBoundingClientRect();
      const rect = link.getBoundingClientRect();
      const x =
        (Math.max(box.left, rect.left) + Math.min(box.right, rect.right)) / 2;
      const y =
        (Math.max(box.top, rect.top) + Math.min(box.bottom, rect.bottom)) / 2;
      if (x < Math.max(box.left, rect.left) || y < Math.max(box.top, rect.top))
        continue;
      if (rect.right <= box.left || rect.left >= box.right) continue;
      if (rect.bottom <= box.top || rect.top >= box.bottom) continue;
      wrapper.style.visibility = 'hidden';
      const below = document.elementFromPoint(x, y);
      wrapper.style.visibility = '';
      const hit = document.elementFromPoint(x, y);
      return {
        link: below !== null && link.contains(below),
        covered: hit !== null && panel.contains(hit),
      };
    }
    return { link: false, covered: false };
  });
  expect(probe.link).toBe(true);
  expect(probe.covered).toBe(true);
  await page.keyboard.press('Escape');
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`${viewport.width}px: the status chip sits above the title and the text uses the full text width`, async () => {
    await Bubble.scenario('several');
    await page.setViewportSize(viewport);
    await page.goto('/');
    await Bubble.open();

    const row = Bubble.rows().first();
    const pill = await row.locator('.pill').boundingBox();
    const headline = await row.locator('.headline').boundingBox();
    const body = await row.locator('div.body').boundingBox();
    expect(pill?.y ?? 0).toBeLessThan(headline?.y ?? 0);
    expect(pill?.x ?? -1).toBeCloseTo(headline?.x ?? -2, 0);
    expect(headline?.width ?? 0).toBeCloseTo(body?.width ?? -1, 0);
    await page.keyboard.press('Escape');
  });
}

const minimumContrast = 4.5;

const viewports = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const;

const panelBackgrounds = new Map<string, number[]>();

for (const mode of ['light', 'dark'] as const) {
  for (const viewport of viewports) {
    test(`${mode} ${viewport.name}: the bubble and panel use the tokens and stay readable`, async () => {
      await Bubble.scenario('several');
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme: 'characters', mode },
      });
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await Bubble.open();
      await expect(Bubble.rows()).toHaveCount(4);

      const palette = await Palette.read(page);

      expect(palette.panel.background).toEqual(palette.surface);
      expect(palette.pill.color).toEqual(palette.warn);
      expect(palette.pill.background).toEqual(palette.warnSurface);
      expect(palette.count.color).toEqual(palette.warn);
      expect(palette.count.background).toEqual(palette.warnSurface);
      expect(palette.headline.color).toEqual(palette.ink);
      expect(palette.meta.color).toEqual(palette.inkMuted);
      for (const [text, behind] of [
        [palette.pill.color, palette.pill.background],
        [palette.count.color, palette.count.background],
        [palette.headline.color, palette.panel.background],
        [palette.meta.color, palette.panel.background],
      ] as const) {
        expect(Palette.contrast(text, behind)).toBeGreaterThanOrEqual(
          minimumContrast,
        );
      }
      panelBackgrounds.set(
        `${mode}-${viewport.name}`,
        palette.panel.background,
      );
      await page.keyboard.press('Escape');
    });
  }
}

test('dark mode changes the panel’s colours from light mode', async () => {
  expect(panelBackgrounds.get('dark-desktop')).not.toEqual(
    panelBackgrounds.get('light-desktop'),
  );
  expect(panelBackgrounds.get('dark-phone')).not.toEqual(
    panelBackgrounds.get('light-phone'),
  );
  await page.request.post(`${missionControl}/api/auth/appearance/update`, {
    data: { theme: 'characters', mode: 'light' },
  });
  await page.setViewportSize({ width: 1280, height: 800 });
});
