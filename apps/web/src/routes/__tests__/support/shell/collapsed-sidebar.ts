import { expect, type Locator, type Page } from '@playwright/test';
import { ShellParts } from './shell-parts.ts';

/** The collapsed sidebar's steps. Nobody here has chosen a width until a test does. */
export class CollapsedSidebar {
  static readonly NEEDS_YOU_STATES = [
    {
      waiting: 3,
      toLookAt: 2,
      name: 'Needs you, 3 waiting, 2 to look at',
      counted: true,
      dotted: false,
    },
    {
      waiting: 0,
      toLookAt: 2,
      name: 'Needs you, 2 to look at',
      counted: false,
      dotted: true,
    },
    {
      waiting: 0,
      toLookAt: 0,
      name: 'Needs you, 0 waiting',
      counted: false,
      dotted: false,
    },
  ];

  static async open(
    page: Page,
    missionControl: string,
    viewport = { width: 1168, height: 800 },
    path = '/',
  ): Promise<void> {
    await ShellParts.signIn({ page, missionControl });
    await page.setViewportSize(viewport);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expect(ShellParts.account(page)).toBeVisible();
  }

  static async crowd(
    page: Page,
    missionControl: string,
    waiting: number,
    toLookAt: number,
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/crowd?waiting=${String(waiting)}&toLookAt=${String(toLookAt)}`,
    );
  }

  static tooltip(page: Page): Locator {
    return page.locator('.sidebar-tooltip');
  }

  static icons(page: Page): Locator {
    return page.locator('.shell > .sidebar .shell-icon:visible');
  }

  static badge(page: Page): Locator {
    return ShellParts.needsYou(page).locator('.count');
  }

  static async quietDot(page: Page): Promise<string> {
    return ShellParts.needsYou(page).evaluate(
      (button) => getComputedStyle(button, '::after').content,
    );
  }

  /** Where the icons, the expand button and the account button sit, which the width must not move. */
  static async anchors(page: Page) {
    const icons = await CollapsedSidebar.icons(page).all();
    const toggle = await ShellParts.box(ShellParts.toggle(page));
    const account = await ShellParts.box(ShellParts.account(page));
    return {
      icons: await Promise.all(
        icons.map(async (icon) => {
          const { x, y } = await ShellParts.box(icon);
          return { x, y };
        }),
      ),
      toggle: { x: toggle.x, y: toggle.y },
      account: { x: account.x, y: account.y },
    };
  }

  static async expectWidth(page: Page, width: number): Promise<void> {
    await expect
      .poll(async () => (await ShellParts.box(ShellParts.sidebar(page))).width)
      .toBe(width);
    expect((await ShellParts.box(page.getByRole('main'))).x).toBe(width);
  }

  /** The theme's orange, as the browser computes it. */
  static async warnColour(page: Page): Promise<string> {
    return page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.backgroundColor = 'var(--warn)';
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
  }
}
