import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { HomeLayout } from './support/objectives/home-layout.ts';
import { ShellLayout } from './support/shell/shell-layout.ts';
import { ShellParts } from './support/shell/shell-parts.ts';
import { type SweptPage, SweptPages } from './support/shell/swept-pages.ts';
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

/** The sweep's steps, on pages as a person with a classic scrollbar sees them, which headless Chromium would otherwise hide. */
class Sweep {
  /** Fills the stubs and sets the window to `width`. */
  static async prepare(page: Page, width: number): Promise<void> {
    await page.setViewportSize({ width, height: 800 });
    await SweptStubs.fill({ page, missionControl });
  }

  /** Opens a filled page as a person with a classic scrollbar sees it. */
  static async open(page: Page, swept: SweptPage): Promise<void> {
    await SweptPages.open({ page, missionControl, swept });
    await ShellLayout.showClassicScrollbar(page);
  }
}

for (const width of [1168, 1280, 1440]) {
  for (const group of groups) {
    test(`at ${width} px the ${group.name} fit beside the sidebar`, async ({
      page,
    }) => {
      test.slow();
      await Sweep.prepare(page, width);

      for (const swept of group.pages) {
        await Sweep.open(page, swept);
        const sidebar = await ShellParts.box(ShellParts.sidebar(page));
        const main = await ShellParts.box(page.getByRole('main'));

        expect
          .soft(await HomeLayout.sidewaysOverflow(page), swept.name)
          .toBe(0);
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
