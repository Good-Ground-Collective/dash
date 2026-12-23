import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { ShellParts } from './support/shell/shell-parts.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

let missionControl = '';

class ViewerPhoto {
  static async choose(mode: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/auth/__stub/viewer-photo?mode=${mode}`,
    );
  }

  static avatar(): Locator {
    return page
      .getByRole('button', { name: 'Account, signed in as Ada Lovelace' })
      .locator('.person-avatar');
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  missionControl = missionControlUrl;
  page = await browser.newPage({ baseURL: baseURL ?? '' });
  await page.request.post(`${missionControlUrl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControlUrl}/api/auth/__stub/sign-in`);
});

test('the account menu names the viewer and shows the build', async () => {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Account, signed in as Ada Lovelace' })
    .click();

  const menu = page.getByRole('menu');
  await expect(
    menu.getByRole('group', { name: /Ada Lovelace/u }),
  ).toBeVisible();
  for (const name of ['Settings', 'Service accounts', 'Sign out']) {
    await expect(menu.getByRole('menuitem', { name })).toBeVisible();
  }
  await expect(
    menu.getByRole('menuitem', { name: 'Release v1.1.1' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/Good-Ground-Collective/dash/releases/tag/v1.1.1',
  );
  await expect(
    menu.getByRole('menuitem', { name: 'Commit 7615036' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/Good-Ground-Collective/dash/commit/7615036f0c2b9a8e1d4f5a6b7c8d9e0f1a2b3c4d',
  );
});

test('the keyboard reaches settings from the menu', async () => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await page
    .getByRole('button', { name: 'Account, signed in as Ada Lovelace' })
    .press('Enter');
  await expect(
    page.getByRole('menuitemcheckbox', { name: /I'm away/u }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/settings/profile');
});

const settingsSections = [
  { href: '/settings/profile', label: 'Profile' },
  { href: '/settings/security', label: 'Security' },
  { href: '/settings/github', label: 'Connections' },
  { href: '/settings/watched-checks', label: 'Watched checks' },
  { href: '/settings/review-bots', label: 'Review bots' },
  { href: '/settings/ticket-links', label: 'Ticket links' },
  { href: '/settings/jira', label: 'Sites' },
  { href: '/settings/status-mapping', label: 'Status mapping' },
  { href: '/settings/service-accounts', label: 'Service accounts' },
  { href: '/settings/benches', label: 'Benches' },
  { href: '/settings/tasks', label: 'Tasks' },
  { href: '/settings/summaries', label: 'Session summaries' },
  { href: '/settings/claude-tokens', label: 'Claude tokens' },
  { href: '/settings/filtered-mentions', label: 'Filtered mentions' },
  {
    href: '/settings/needs-you-diagnostics',
    label: 'Needs you diagnostics',
  },
  { href: '/settings/briefings', label: 'Spend' },
] as const;

test('the settings sidebar groups the sections and marks the current one', async () => {
  await page.goto('/settings');
  await expect(page).toHaveURL('/settings/profile');
  const sidebar = page.getByRole('navigation', { name: 'Settings sections' });
  for (const group of [
    'Account',
    'GitHub',
    'Jira',
    'Objectives',
    'Agents',
    'Mentions',
    'Diagnostics',
    'Briefings',
  ]) {
    await expect(sidebar.getByText(group, { exact: true })).toBeVisible();
  }

  for (const section of settingsSections) {
    await page.goto(section.href);
    await expect(
      sidebar.getByRole('link', { name: section.label, exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test.describe('retired settings URLs', () => {
  const moved = [
    { from: '/settings/appearance', to: '/settings/profile#appearance' },
    { from: '/settings/notifications', to: '/settings/profile#notifications' },
    { from: '/settings/passkeys', to: '/settings/security#passkeys' },
    {
      from: '/settings/recovery-codes',
      to: '/settings/security#recovery-codes',
    },
  ] as const;

  for (const { from, to } of moved) {
    test(`${from} redirects to ${to}`, async () => {
      const response = await page.request.get(from, { maxRedirects: 0 });
      expect(response.status()).toBe(308);
      expect(response.headers()['location']).toBe(to);

      await page.goto(from);
      const [path, anchor] = to.split('#');
      await expect(page).toHaveURL(to);
      await expect(page.locator(`#${anchor}`)).toBeVisible();
      await expect(
        page
          .getByRole('navigation', { name: 'Settings sections' })
          .locator('[aria-current="page"]'),
      ).toHaveAttribute('href', path ?? '');
    });
  }
});

test('the account menu marks its most specific entry current on every settings page', async () => {
  for (const section of settingsSections) {
    await page.goto(section.href);
    await page
      .getByRole('button', { name: 'Account, signed in as Ada Lovelace' })
      .click();
    const onServiceAccounts = section.href === '/settings/service-accounts';
    const current = onServiceAccounts ? 'Service accounts' : 'Settings';
    const other = onServiceAccounts ? 'Settings' : 'Service accounts';
    await expect(
      page.getByRole('menuitem', { name: current, exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(
      page.getByRole('menuitem', { name: other, exact: true }),
    ).not.toHaveAttribute('aria-current');
    await page.keyboard.press('Escape');
  }
});

const phone = { width: 390, height: 844 } as const;
const desktop = { width: 1280, height: 720 } as const;

/** Layout checks for the phone-width viewport. */
class PhoneLayout {
  /**
   * Whether something else paints over the middle of the element, or it sits
   * outside the viewport. An open menu turns off pointer events on the body,
   * which hit testing honours, so they are switched back on for the probe.
   */
  static async isCovered(locator: Locator): Promise<boolean> {
    return locator.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const inView =
        box.top >= 0 &&
        box.left >= 0 &&
        box.right <= window.innerWidth &&
        box.bottom <= window.innerHeight;
      const bodyPointerEvents = document.body.style.pointerEvents;
      document.body.style.pointerEvents = 'auto';
      const topmost = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      document.body.style.pointerEvents = bodyPointerEvents;
      return !inView || topmost === null || !element.contains(topmost);
    });
  }
}

test('main pages fit a phone without scrolling sideways', async () => {
  await page.setViewportSize(phone);
  const paths = ['/', ...settingsSections.map((section) => section.href)];
  for (const path of paths) {
    await page.goto(path);
    expect(await ShellParts.scrollsSideways(page), path).toBe(false);
  }
});

test('on a phone the settings section picker sits above the section', async () => {
  await page.setViewportSize(phone);
  await page.goto('/settings/security');

  await expect(
    page.getByRole('navigation', { name: 'Settings sections' }),
  ).toBeHidden();
  const picker = await page
    .getByRole('button', { name: /Section/ })
    .boundingBox();
  const heading = await page
    .getByRole('heading', { name: 'Security', level: 1 })
    .boundingBox();

  expect(picker).not.toBeNull();
  expect(heading).not.toBeNull();
  expect((picker?.y ?? 0) + (picker?.height ?? 0)).toBeLessThanOrEqual(
    heading?.y ?? 0,
  );
});

test('on a phone every settings section link in the picker sheet is a 44px tap target', async () => {
  await page.setViewportSize(phone);
  await page.goto('/settings/security');
  await page.getByRole('button', { name: /Section/ }).click();

  const sheet = page.getByRole('dialog', { name: 'Settings sections' });
  await expect(sheet).toBeVisible();
  const links = sheet.getByRole('link');
  expect(await links.count()).toBe(settingsSections.length);
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box, await link.innerText()).not.toBeNull();
    expect(box?.height ?? 0, await link.innerText()).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0, await link.innerText()).toBeGreaterThanOrEqual(120);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(phone.width);
  }

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('on a phone the open account menu sits above the top bar', async () => {
  await page.setViewportSize(phone);
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Account, signed in as Ada Lovelace' })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Ada Lovelace' });
  const heading = sheet.getByText('Ada Lovelace');
  await expect(heading).toBeVisible();

  await expect.poll(async () => PhoneLayout.isCovered(heading)).toBe(false);

  const monoLoaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some(
      (face) =>
        face.family === 'Geist Mono Variable' && face.status === 'loaded',
    );
  });
  expect(monoLoaded).toBe(true);

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.setViewportSize(desktop);
});

test('in a short window below the sidebar width, the account menu scrolls inside the window', async () => {
  await page.setViewportSize({ width: 1024, height: 280 });
  await page.goto('/');
  await ShellParts.account(page).click();
  const menu = page.getByRole('menu');

  await ShellParts.expectInsideWindow(page, menu);
  expect(
    await menu.evaluate(
      (element) => element.scrollHeight - element.clientHeight,
    ),
  ).toBeGreaterThan(0);
  const last = menu.getByRole('menuitem').last();
  await expect(last).not.toBeInViewport({ ratio: 1 });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await ShellParts.expectInsideWindow(page, menu);

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.setViewportSize(desktop);
});

test('the page stays clickable after the menu closes, and sign out returns to sign-in', async () => {
  await page
    .getByRole('button', { name: 'Account, signed in as Ada Lovelace' })
    .click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();

  await expect(page).toHaveURL('/sign-in');
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'Signed out' })).toBeVisible();
});

test('sign-in and recovery fit a phone without scrolling sideways', async () => {
  await page.setViewportSize(phone);
  for (const path of ['/sign-in', '/recover', '/recover/passkey']) {
    await page.goto(path);
    expect(await ShellParts.scrollsSideways(page), path).toBe(false);
  }
});

test('the account button shows the viewer’s photo, or initials without one or when it fails to load', async () => {
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await ViewerPhoto.choose('available');
  await page.goto('/');
  const photo = ViewerPhoto.avatar().locator('img');
  await expect(photo).toHaveAttribute('alt', 'Ada Lovelace');
  await expect(photo).toHaveAttribute('width', '36');
  await expect(photo).toHaveAttribute('loading', 'lazy');
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  await ViewerPhoto.choose('broken');
  await page.goto('/');
  await expect(ViewerPhoto.avatar()).toHaveText('AL');
  await expect(ViewerPhoto.avatar().locator('img')).toHaveCount(0);

  await ViewerPhoto.choose('none');
  await page.goto('/');
  await expect(ViewerPhoto.avatar()).toHaveText('AL');
});
