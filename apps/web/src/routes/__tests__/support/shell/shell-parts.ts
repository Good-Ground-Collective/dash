import { expect, type Locator, type Page } from '@playwright/test';

/** The shell's parts as the person sees them, and the stub's control over who is signed in and what waits. */
export class ShellParts {
  static async signIn({
    page,
    missionControl,
  }: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  static sidebar(page: Page): Locator {
    return page.locator('.shell > .sidebar');
  }

  static topBar(page: Page): Locator {
    return page.locator('.topbar');
  }

  /** The workspace menu's button, where signed-out visitors have the Dash link. */
  static workspace(page: Page): Locator {
    return page.getByRole('button', {
      name: 'Workspace, Good Ground Collective',
    });
  }

  static navigation(page: Page): Locator {
    return page.getByRole('navigation', { name: 'Primary' });
  }

  static toggle(page: Page): Locator {
    return page.getByRole('button', { name: /^(Expand|Collapse) sidebar$/u });
  }

  static account(page: Page): Locator {
    return page.getByRole('button', {
      name: 'Account, signed in as Ada Lovelace',
    });
  }

  static needsYou(page: Page): Locator {
    return page.getByRole('button', { name: /^Needs you, /u });
  }

  static pill(page: Page): Locator {
    return page.getByRole('status').filter({ hasText: /^\s*Away\s*$/u });
  }

  /** The regions Tab passes through from the workspace menu to the end of the page, in turn. */
  static async tabbedRegions(page: Page): Promise<string[]> {
    await ShellParts.workspace(page).focus();
    const regions = ['navigation'];
    for (let press = 0; press < 100; press += 1) {
      await page.keyboard.press('Tab');
      const region = await page.evaluate(() => {
        const focused = document.activeElement;
        if (focused?.closest('.needs-you')) return 'needs you';
        if (focused?.closest('main')) return 'content';
        if (focused?.closest('.topbar')) return 'navigation';
        return null;
      });
      if (region === null) return regions;
      if (region !== regions.at(-1)) regions.push(region);
    }
    return regions;
  }

  static async expectKeyboardOrder(page: Page): Promise<void> {
    const width = page.viewportSize()?.width ?? 0;
    await expect(ShellParts.needsYou(page)).toHaveCount(1);
    expect(await ShellParts.tabbedRegions(page)).toEqual(
      width >= 1168
        ? ['navigation', 'needs you', 'content']
        : ['navigation', 'content', 'needs you'],
    );
  }

  static async box(part: Locator) {
    await expect(part).toBeVisible();
    const box = await part.boundingBox();
    if (box === null) throw new Error('The part has no box.');
    return { ...box, right: box.x + box.width, bottom: box.y + box.height };
  }

  static async expectInsideWindow(page: Page, part: Locator): Promise<void> {
    const window = page.viewportSize() ?? { width: 0, height: 0 };
    await expect
      .poll(async () => {
        const box = await ShellParts.box(part);
        return (
          box.x >= 0 &&
          box.y >= 0 &&
          box.right <= window.width &&
          box.bottom <= window.height
        );
      })
      .toBe(true);
  }

  static async scrollsSideways(page: Page): Promise<boolean> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
  }
}
