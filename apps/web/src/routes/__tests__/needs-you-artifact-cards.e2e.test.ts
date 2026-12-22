import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { libraryArtifactIds } from '#support/artifacts/artifact-library-samples.ts';
import { SidebarChoiceSetup } from './support/shell/sidebar-choice-setup.ts';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

const settingsHref = `/artifacts/${libraryArtifactIds.settings}`;

/** Where the person sees the cards, and the ways to change what the stub's Mission Control holds. */
class Surfaces {
  static popover(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Needs you' });
  }

  static homeCards(): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name: 'To look at', exact: true });
  }

  static bubble(label: string): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: label, exact: true });
  }

  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=${name}`,
    );
  }

  static async crowd(props: {
    waiting: number;
    toLookAt: number;
  }): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/crowd?waiting=${String(props.waiting)}&toLookAt=${String(props.toLookAt)}`,
    );
  }

  /** The pieces of the bubble's text that break onto a second line or reach past the bubble, as rendered. */
  static async misplacedBubbleText(): Promise<string[]> {
    return page.locator('.needs-you .bubble').evaluate((bubble) => {
      const pill = bubble.getBoundingClientRect();
      return [...bubble.querySelectorAll(':scope > span')].flatMap((piece) => {
        const range = document.createRange();
        range.selectNodeContents(piece);
        const rects = [...range.getClientRects()].filter(
          (rect) => rect.width > 0,
        );
        const lines = new Set(rects.map((rect) => Math.round(rect.top)));
        const inside = rects.every(
          (rect) =>
            rect.left >= pill.left &&
            rect.right <= pill.right &&
            rect.top >= pill.top &&
            rect.bottom <= pill.bottom,
        );
        return lines.size === 1 && inside ? [] : [piece.textContent.trim()];
      });
    });
  }

  static async openPopover(label: string): Promise<void> {
    await Surfaces.bubble(label).click();
    await expect(Surfaces.popover()).toBeVisible();
  }

  static async scrollsSideways(): Promise<boolean> {
    return page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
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
  await page.request.post(
    `${missionControl}/api/artifacts/__stub/library?name=few`,
  );
});

test.afterEach(async () => {
  await page.setViewportSize(desktop);
  await page.request.post(`${missionControl}/api/auth/appearance/update`, {
    data: { theme: 'characters', mode: 'light' },
  });
});

test('with only cards the bubble says there are things to look at, and the page title carries no number', async () => {
  await Surfaces.scenario('cards');
  await page.goto('/');

  await expect(Surfaces.bubble('Needs you, 2 to look at')).toHaveText(
    '2 to look at',
  );
  await expect(page).toHaveTitle('Home · Dash');

  await Surfaces.openPopover('Needs you, 2 to look at');
  await expect(Surfaces.popover()).not.toContainText('Nothing needs you');
  await expect(
    Surfaces.popover().getByRole('heading', { name: 'To look at' }),
  ).toBeVisible();
  await expect(Surfaces.popover().locator('li.item')).toHaveCount(2);
});

for (const theme of ['characters', 'disciplined']) {
  for (const { waiting, toLookAt, label, shown } of [
    {
      waiting: 0,
      toLookAt: 1,
      label: 'Needs you, 1 to look at',
      shown: /^\s*1 to look at\s*$/u,
    },
    {
      waiting: 0,
      toLookAt: 12,
      label: 'Needs you, 12 to look at',
      shown: /^\s*12 to look at\s*$/u,
    },
    {
      waiting: 12,
      toLookAt: 0,
      label: 'Needs you, 12 waiting',
      shown: /^\s*Needs you\s*12\s*$/u,
    },
  ]) {
    test(`the bubble keeps its text on one line with ${String(waiting)} waiting and ${String(toLookAt)} to look at, in ${theme}`, async () => {
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode: 'light' },
      });
      await Surfaces.crowd({ waiting, toLookAt });
      await SidebarChoiceSetup.expanded(page);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      for (const width of [1168, 1280, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(Surfaces.bubble(label)).toHaveText(shown);
        expect(
          await Surfaces.misplacedBubbleText(),
          `at ${String(width)} px`,
        ).toEqual([]);
      }
    });
  }
}

test('a card shows the artifact’s title, thumbnail, agent and time, and links to its page', async () => {
  await Surfaces.scenario('cards');
  await page.goto('/');

  const card = Surfaces.homeCards().locator('li.item', {
    hasText: 'Settings page',
  });
  await expect(card.locator('.headline')).toHaveText('Settings page');
  await expect(card.locator('img')).toHaveAttribute('src', /^data:image/u);
  await expect(card.locator('.agent')).toHaveText('juniper');
  await expect(card.locator('time')).toHaveText(
    /^(just now|\d+ (minutes?|hours?|days?) ago)$/u,
  );
  await expect(
    card.getByRole('link', { name: 'Open artifact' }),
  ).toHaveAttribute('href', settingsHref);
  await expect(
    Surfaces.homeCards()
      .locator('li.item', { hasText: 'Release notes' })
      .locator('img'),
  ).toHaveCount(0);
});

test('cards are listed after what is waiting and are left out of the number and the title', async () => {
  await Surfaces.scenario('cards-with-question');
  await page.goto('/');

  await expect(
    Surfaces.bubble('Needs you, 1 waiting, 1 to look at'),
  ).toHaveText(/Needs you\s*1/u);
  await expect(page).toHaveTitle('(1) Home · Dash');

  await Surfaces.openPopover('Needs you, 1 waiting, 1 to look at');
  const kinds = Surfaces.popover().locator('li.item .pill');
  await expect(kinds).toHaveText(['Question', 'To look at']);
});

test('an item of a kind the app does not know is skipped and every other item still shows', async () => {
  await Surfaces.scenario('cards-with-unknown-kind');
  await page.goto('/');

  await expect(
    Surfaces.bubble('Needs you, 1 waiting, 1 to look at'),
  ).toBeVisible();
  await Surfaces.openPopover('Needs you, 1 waiting, 1 to look at');
  await expect(Surfaces.popover().locator('li.item')).toHaveCount(2);
});

test('Dismiss clears a card for good and the bubble stops mentioning it', async () => {
  await Surfaces.scenario('cards');
  await page.goto('/');
  await Surfaces.openPopover('Needs you, 2 to look at');
  const rows = Surfaces.popover().locator('li.item');

  const request = page.waitForRequest(
    (sent) => sent.method() === 'POST' && sent.url().endsWith('/dismiss'),
  );
  await rows.first().getByRole('button', { name: 'Dismiss' }).click();
  await request;

  await expect(rows).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(Surfaces.bubble('Needs you, 1 to look at')).toBeVisible();

  await page.reload();
  await expect(Surfaces.bubble('Needs you, 1 to look at')).toBeVisible();
});

test('opening the artifact’s page marks it as seen, and loading the page without a browser does not', async () => {
  await Surfaces.scenario('cards');
  const preview = await page.request.get(settingsHref);
  expect(preview.ok()).toBe(true);
  await page.goto('/');
  await expect(Surfaces.bubble('Needs you, 2 to look at')).toBeVisible();

  const request = page.waitForRequest(
    (sent) => sent.method() === 'POST' && sent.url().endsWith('/dismiss'),
  );
  await Surfaces.homeCards()
    .getByRole('link', { name: 'Open artifact' })
    .first()
    .click();
  await request;

  await expect(page).toHaveURL(new RegExp(`${settingsHref}$`, 'u'));
  await expect(Surfaces.bubble('Needs you, 1 to look at')).toBeVisible();

  await page.goto('/');
  await expect(Surfaces.bubble('Needs you, 1 to look at')).toBeVisible();
});

test('a card that reaches the list while its artifact’s page is open is marked as seen too', async () => {
  await Surfaces.scenario('empty');
  await page.goto(settingsHref);
  await expect(page.getByRole('heading', { name: /^Comments/u })).toBeVisible();

  const request = page.waitForRequest(
    (sent) => sent.method() === 'POST' && sent.url().endsWith('/dismiss'),
  );
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/open?item=artifact-card`,
  );
  await request;

  await page.goto('/');
  await expect(Surfaces.homeCards()).toHaveCount(0);
});

test('a card works at 390 px with 44 px touch targets and nothing scrolls sideways', async () => {
  await page.setViewportSize(phone);
  await Surfaces.scenario('cards');
  await page.goto('/');

  const homeCard = Surfaces.homeCards().locator('li.item').first();
  await TapTargets.expectTallEnough(
    homeCard.getByRole('button', { name: 'Dismiss' }),
  );
  await TapTargets.expectHitAreaTallEnough(
    homeCard.getByRole('link', { name: 'Open artifact' }),
  );
  expect(await Surfaces.scrollsSideways()).toBe(false);

  await Surfaces.openPopover('Needs you, 2 to look at');
  const inPopover = Surfaces.popover().locator('li.item').first();
  await TapTargets.expectTallEnough(
    inPopover.getByRole('button', { name: 'Dismiss' }),
  );
  const popoverLink = inPopover.getByRole('link', { name: 'Open artifact' });
  await expect(async () => {
    await TapTargets.expectHitAreaTallEnough(popoverLink);
  }).toPass({ timeout: 10_000 });
  expect(await Surfaces.scrollsSideways()).toBe(false);
});
