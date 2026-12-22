import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import { SidebarChoiceSetup } from './support/shell/sidebar-choice-setup.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const presenceSchema = z.object({ away: z.boolean() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

class Away {
  static async start(page: Page): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  }

  static async stub(page: Page, name: string, query = ''): Promise<void> {
    await page.request.post(
      `${missionControl}/api/people/me/presence/__stub/${name}${query}`,
    );
  }

  static account(page: Page): Locator {
    return page.getByRole('button', {
      name: 'Account, signed in as Ada Lovelace',
    });
  }

  static pill(page: Page): Locator {
    return page.getByRole('status').filter({ hasText: /^\s*Away\s*$/u });
  }

  static async stored(page: Page): Promise<boolean> {
    const response = await page.request.fetch(
      `${missionControl}/api/people/me/presence`,
    );
    return presenceSchema.parse(await response.json()).away;
  }

  static async scrollsSideways(page: Page): Promise<boolean> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test('the account menu switches I’m away, and the shell shows the pill', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await Away.start(page);
  await page.goto('/');
  await expect(Away.account(page)).toBeVisible();
  await expect(Away.pill(page)).toBeHidden();

  await Away.account(page).click();
  const item = page.getByRole('menuitemcheckbox', { name: /I'm away/u });
  await expect(item).toHaveAttribute('aria-checked', 'false');
  await expect(item).toContainText('Questions come to Dash, not the terminal');
  await item.click();

  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect(Away.pill(page)).toBeVisible();
  expect(await Away.stored(page)).toBe(true);

  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'false');
  await expect(Away.pill(page)).toBeHidden();
  expect(await Away.stored(page)).toBe(false);
});

test('Settings › Profile has I’m away as a switch with its explanation', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await Away.start(page);
  await page.goto('/settings/profile');

  const away = page.getByRole('switch', { name: "I'm away" });
  await expect(away).toHaveAttribute('aria-checked', 'false');
  await expect(
    page.getByText(
      'Questions from ordinary sessions come to Dash and your phone instead of the terminal. Orchestrators always ask in Dash.',
    ),
  ).toBeVisible();

  await away.click();
  await expect(away).toHaveAttribute('aria-checked', 'true');
  await expect(Away.pill(page)).toBeVisible();
  expect(await Away.stored(page)).toBe(true);

  await page.reload();
  await expect(away).toHaveAttribute('aria-checked', 'true');
  await away.click();
  await expect(away).toHaveAttribute('aria-checked', 'false');
  await expect(Away.pill(page)).toBeHidden();
});

test('a failed switch goes back and says so', async ({ page }) => {
  await page.setViewportSize(desktop);
  await Away.start(page);
  await Away.stub(page, 'refuse', '?on=true');
  await page.goto('/settings/profile');
  const away = page.getByRole('switch', { name: "I'm away" });

  await away.click();

  await expect(page.getByRole('alert')).toContainText(
    "Dash could not change I'm away",
  );
  await expect(away).toHaveAttribute('aria-checked', 'false');
  await expect(Away.pill(page)).toBeHidden();
  await Away.stub(page, 'refuse', '?on=false');
});

test('another device’s switch shows within a second, and a missed one shows after the stream reconnects', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await Away.start(page);
  await page.goto('/settings/profile');
  const away = page.getByRole('switch', { name: "I'm away" });
  await expect(away).toHaveAttribute('aria-checked', 'false');
  await expect
    .poll(
      async () => {
        await Away.stub(page, 'remote', '?away=true');
        return away.getAttribute('aria-checked');
      },
      { timeout: 5000 },
    )
    .toBe('true');

  await Away.stub(page, 'remote', '?away=false');
  await expect(away).toHaveAttribute('aria-checked', 'false', {
    timeout: 1000,
  });
  await expect(Away.pill(page)).toBeHidden();

  await Away.stub(page, 'silent', '?away=true');
  await expect(away).toHaveAttribute('aria-checked', 'false');
  await Away.stub(page, 'drop');
  await expect(away).toHaveAttribute('aria-checked', 'true');
  await expect(Away.pill(page)).toBeVisible();
});

test('the pill is highlighted yellow in disciplined and warn tinted in characters, light and dark', async ({
  page,
}) => {
  await page.setViewportSize(desktop);
  await SidebarChoiceSetup.expanded(page);
  await Away.start(page);
  await Away.stub(page, 'silent', '?away=true');
  await page.goto('/');
  const pill = Away.pill(page);
  await expect(pill).toBeVisible();

  const colours = async (theme: string, mode: string) => {
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: { theme, mode },
    });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(pill).toBeVisible();
    return pill.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: style.borderTopColor,
      };
    });
  };

  const light = await colours('disciplined', 'light');
  expect(light.background).toBe('rgb(255, 226, 106)');
  expect(light.color).toBe('rgb(21, 20, 19)');
  expect(light.border).toBe('rgb(21, 20, 19)');
  const dark = await colours('disciplined', 'dark');
  expect(dark.background).toBe('rgb(107, 88, 20)');
  expect(dark.color).not.toBe(dark.background);

  const warm = await colours('characters', 'light');
  expect(warm.background).toBe('rgb(251, 238, 221)');
  expect(warm.color).toBe('rgb(161, 76, 6)');
  const warmDark = await colours('characters', 'dark');
  expect(warmDark.background).toBe('rgb(58, 44, 28)');
  expect(warmDark.color).toBe('rgb(242, 174, 107)');
});

test.describe('on a phone', () => {
  test('the account menu is a bottom sheet that starts with the I’m away switch', async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await Away.start(page);
    await page.goto('/');
    await Away.account(page).click();

    const sheet = page.getByRole('dialog', { name: 'Ada Lovelace' });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box?.width).toBe(phone.width);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(phone.height);

    const away = sheet.getByRole('switch', { name: "I'm away" });
    await expect(away).toHaveAttribute('aria-checked', 'false');
    await expect(away).toContainText(
      'Questions from ordinary sessions come to Dash and your phone instead of the terminal.',
    );
    await expect(sheet.getByText('Switch it off at your desk')).toBeVisible();
    const switchBox = await away.boundingBox();
    const settingsBox = await sheet
      .getByRole('link', { name: 'Settings', exact: true })
      .boundingBox();
    expect(switchBox?.y ?? 0).toBeLessThan(settingsBox?.y ?? 0);

    for (const row of [
      away,
      sheet.getByRole('link', { name: 'Settings', exact: true }),
      sheet.getByRole('button', { name: 'Sign out' }),
    ]) {
      await TapTargets.expectTallEnough(row);
    }
    expect(await Away.scrollsSideways(page)).toBe(false);

    await away.click();
    await expect(away).toHaveAttribute('aria-checked', 'true');
    await expect(Away.pill(page)).toBeVisible();
    expect(await Away.stored(page)).toBe(true);
    expect(await Away.scrollsSideways(page)).toBe(false);

    await away.click();
    await expect(away).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('the pill and Settings fit 390 px without sideways scrolling', async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await Away.start(page);
    await Away.stub(page, 'silent', '?away=true');
    for (const path of ['/', '/settings/profile']) {
      await page.goto(path);
      await expect(Away.pill(page)).toBeVisible();
      expect(await Away.scrollsSideways(page), path).toBe(false);
    }
    await TapTargets.expectTallEnough(
      page.getByRole('switch', { name: "I'm away" }),
    );
  });
});
