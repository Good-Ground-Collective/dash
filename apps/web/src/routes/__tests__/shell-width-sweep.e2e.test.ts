import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { sidebarChoiceCookie } from '#lib/shell/sidebar/sidebar-choice-cookie.ts';
import { HomeLayout } from './support/objectives/home-layout.ts';
import { ShellLayout } from './support/shell/shell-layout.ts';
import { ShellParts } from './support/shell/shell-parts.ts';
import { SidebarChoiceSetup } from './support/shell/sidebar-choice-setup.ts';
import type { SweptPage } from './support/shell/swept-page.ts';
import { SweptPages } from './support/shell/swept-pages.ts';
import { SweptStubs } from './support/shell/swept-stubs.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const groups: { name: string; pages: SweptPage[] }[] = [
  { name: 'main pages', pages: SweptPages.MAIN },
  { name: 'GitHub', pages: SweptPages.GITHUB },
  { name: 'Benches', pages: SweptPages.BENCHES },
  { name: 'Settings', pages: SweptPages.settings() },
];

let missionControl = '';

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test.beforeEach(async ({ page }) => {
  await SidebarChoiceSetup.expanded(page);
});

/** The sweep's steps. Pages are measured with a classic scrollbar, because headless Chromium hides scrollbars. */
class Sweep {
  static async prepare(page: Page, width: number): Promise<void> {
    await page.setViewportSize({ width, height: 800 });
    await SweptStubs.fill({ page, missionControl });
  }

  static async open(page: Page, swept: SweptPage): Promise<void> {
    await SweptPages.open({ page, missionControl, swept });
    await ShellLayout.showClassicScrollbar(page);
  }
}

for (const { width, sidebarWidth } of [
  { width: 1168, sidebarWidth: 224 },
  { width: 1280, sidebarWidth: 224 },
  { width: 1440, sidebarWidth: 224 },
  { width: 1168, sidebarWidth: 68 },
]) {
  for (const group of groups) {
    test(`at ${width} px the ${group.name} fit beside a ${sidebarWidth} px sidebar`, async ({
      page,
    }) => {
      test.slow();
      if (sidebarWidth === 68) {
        await page.context().clearCookies({ name: sidebarChoiceCookie.name });
      }
      await Sweep.prepare(page, width);

      for (const swept of group.pages) {
        await Sweep.open(page, swept);
        const sidebar = await ShellParts.box(ShellParts.sidebar(page));
        const main = await ShellParts.box(page.getByRole('main'));

        expect
          .soft(await HomeLayout.sidewaysOverflow(page), swept.name)
          .toBe(0);
        expect.soft(sidebar.width, swept.name).toBe(sidebarWidth);
        expect.soft(main.x, swept.name).toBeGreaterThanOrEqual(sidebar.right);
        expect
          .soft(await ShellLayout.underSidebar(page), swept.name)
          .toEqual([]);
      }
    });
  }
}

for (const { swept, columns } of [
  { swept: SweptPages.HOME, columns: '.columns > .column' },
  { swept: SweptPages.GITHUB_MINE, columns: '.groups > .group-panel' },
]) {
  test(`at 1168 px ${swept.name} shows two columns`, async ({ page }) => {
    await Sweep.prepare(page, 1168);
    await Sweep.open(page, swept);

    const first = await ShellParts.box(page.locator(columns).nth(0));
    const second = await ShellParts.box(page.locator(columns).nth(1));
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThanOrEqual(first.right);
  });
}

test('at 1168 px every Settings section is at least 640 px wide beside the Settings navigation', async ({
  page,
}) => {
  test.slow();
  await Sweep.prepare(page, 1168);

  for (const swept of SweptPages.settings()) {
    await Sweep.open(page, swept);
    const navigation = await ShellParts.box(
      page.locator('.settings > .sidebar'),
    );
    const section = await ShellParts.box(page.locator('.settings > .section'));

    expect.soft(section.x, swept.name).toBeGreaterThanOrEqual(navigation.right);
    expect.soft(section.width, swept.name).toBeGreaterThanOrEqual(640);
  }
});

test('at 1168 px Watched checks keeps repo names whole and lines the Custom badge up under them', async ({
  page,
}) => {
  await Sweep.prepare(page, 1168);
  await Sweep.open(page, SweptPages.WATCHED_CHECKS);

  const gateway = page
    .getByRole('row', { name: /quiet-harbor\/gateway/u })
    .locator('.name');
  const lines = await gateway.evaluate(
    (name) => new Set([...name.getClientRects()].map((rect) => rect.top)).size,
  );
  expect(lines, 'lines taken by quiet-harbor/gateway').toBe(1);

  const web = page.getByRole('row', { name: /acme-labs\/web/u });
  const name = await ShellParts.box(web.locator('.name'));
  const badge = await ShellParts.box(web.locator('.custom'));
  expect(badge.y, 'the Custom badge wraps').toBeGreaterThanOrEqual(name.bottom);
  expect(badge.x, 'left edge of the Custom badge').toBe(name.x);
});
