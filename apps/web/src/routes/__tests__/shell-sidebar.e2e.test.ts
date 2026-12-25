import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { ShellParts } from './support/shell/shell-parts.ts';
import { SidebarChoiceSetup } from './support/shell/sidebar-choice-setup.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test.beforeEach(async ({ page }) => {
  await SidebarChoiceSetup.expanded(page);
});

for (const theme of ['characters', 'disciplined']) {
  for (const mode of ['light', 'dark']) {
    test(`from 1168 px the expanded navigation is a sidebar that stays put, in ${theme} ${mode}`, async ({
      page,
    }) => {
      await ShellParts.signIn({ page, missionControl });
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode },
      });
      await page.setViewportSize({ width: 1168, height: 360 });
      await page.goto('/settings/profile');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);

      const atTop = await ShellParts.box(ShellParts.sidebar(page));
      expect(atTop).toMatchObject({ x: 0, y: 0, width: 224, height: 360 });
      expect((await ShellParts.box(page.getByRole('main'))).x).toBe(224);
      await expect(ShellParts.sidebar(page)).toHaveCSS(
        'border-right-style',
        'solid',
      );

      await page.mouse.move(700, 200);
      await page.mouse.wheel(0, 600);
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(0);
      expect(await ShellParts.box(ShellParts.sidebar(page))).toEqual(atTop);
    });
  }
}

test('the sidebar holds the workspace, the links, the account with the Away pill, then Needs you', async ({
  page,
}) => {
  await ShellParts.signIn({ page, missionControl });
  await page.request.post(
    `${missionControl}/api/people/me/presence/__stub/silent?away=true`,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');

  const sidebar = await ShellParts.box(ShellParts.sidebar(page));
  const workspace = await ShellParts.box(ShellParts.workspace(page));
  const navigation = await ShellParts.box(ShellParts.navigation(page));
  const account = await ShellParts.box(ShellParts.account(page));
  const pill = await ShellParts.box(ShellParts.pill(page));
  const needsYou = await ShellParts.box(ShellParts.needsYou(page));

  expect(workspace.bottom).toBeLessThanOrEqual(navigation.y);
  expect(navigation.bottom).toBeLessThanOrEqual(account.y);
  expect(account.bottom).toBeLessThanOrEqual(needsYou.y);
  const toggle = await ShellParts.box(ShellParts.toggle(page));
  expect(navigation.bottom).toBeLessThanOrEqual(toggle.y);
  expect(toggle.bottom).toBeLessThanOrEqual(account.y);
  expect(pill.x).toBeGreaterThanOrEqual(account.right);
  expect(pill.right).toBeLessThanOrEqual(sidebar.right);
  expect(needsYou.right).toBeLessThanOrEqual(sidebar.right);
  expect(sidebar.bottom - needsYou.bottom).toBeLessThan(24);

  const links = await ShellParts.navigation(page).getByRole('link').all();
  const boxes = await Promise.all(links.map((link) => ShellParts.box(link)));
  for (const [index, box] of boxes.entries()) {
    expect(box.width).toBe(boxes[0]?.width);
    expect(box.y).toBeGreaterThanOrEqual(boxes[index - 1]?.bottom ?? 0);
  }
});

for (const width of [1167, 390]) {
  test(`at ${width} px the navigation is the top bar, with Needs you floating at the bottom left`, async ({
    page,
  }) => {
    await ShellParts.signIn({ page, missionControl });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/settings/profile');

    const topBar = await ShellParts.box(ShellParts.topBar(page));
    expect(topBar).toMatchObject({ x: 0, y: 0, width });
    expect(topBar.height).toBeLessThan(160);
    await expect(ShellParts.topBar(page)).toHaveCSS('position', 'sticky');

    const needsYou = await ShellParts.box(ShellParts.needsYou(page));
    expect(needsYou.x).toBeLessThan(32);
    expect(800 - needsYou.bottom).toBeLessThan(32);
    expect(needsYou.width).toBeLessThan(224);

    await page.mouse.wheel(0, 600);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
    expect(await ShellParts.box(ShellParts.topBar(page))).toEqual(topBar);
    expect(await ShellParts.box(ShellParts.needsYou(page))).toEqual(needsYou);

    await ShellParts.needsYou(page).click();
    const panel = page.getByRole('dialog', { name: 'Needs you' });
    await ShellParts.expectInsideWindow(page, panel);
    expect((await ShellParts.box(panel)).bottom).toBeLessThanOrEqual(
      needsYou.y,
    );
  });
}

test('in a short window the links scroll, and the account and Needs you stay visible', async ({
  page,
}) => {
  await ShellParts.signIn({ page, missionControl });
  await page.setViewportSize({ width: 1280, height: 360 });
  await page.goto('/');

  const navigation = ShellParts.navigation(page);
  expect(
    await navigation.evaluate((nav) => nav.scrollHeight - nav.clientHeight),
  ).toBeGreaterThan(0);
  await ShellParts.expectInsideWindow(page, ShellParts.toggle(page));
  await ShellParts.expectInsideWindow(page, ShellParts.account(page));
  await ShellParts.expectInsideWindow(page, ShellParts.needsYou(page));

  const last = navigation.getByRole('link').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

for (const height of [800, 360]) {
  test(`the account menu and the Needs you panel open inside a ${height} px tall window`, async ({
    page,
  }) => {
    await ShellParts.signIn({ page, missionControl });
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=orphans`,
    );
    await page.setViewportSize({ width: 1280, height });
    await page.goto('/');

    await ShellParts.account(page).click();
    const menu = page.getByRole('menu');
    await ShellParts.expectInsideWindow(page, menu);
    await page.getByRole('menuitem', { name: 'Sign out' }).focus();
    await expect(
      page.getByRole('menuitem', { name: 'Sign out' }),
    ).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    await ShellParts.needsYou(page).click();
    const panel = page.getByRole('dialog', { name: 'Needs you' });
    await ShellParts.expectInsideWindow(page, panel);
    expect((await ShellParts.box(panel)).x).toBeGreaterThanOrEqual(
      (await ShellParts.box(ShellParts.needsYou(page))).right,
    );
  });
}

test('turning on Away from the open menu leaves the account button where it was', async ({
  page,
}) => {
  await ShellParts.signIn({ page, missionControl });
  await page.setViewportSize({ width: 1168, height: 800 });
  await page.goto('/');
  const before = await ShellParts.box(ShellParts.account(page));

  await ShellParts.account(page).click();
  await page.getByRole('menuitemcheckbox', { name: /I'm away/u }).click();
  await expect(ShellParts.pill(page)).toBeVisible();
  await page.keyboard.press('Escape');

  expect(await ShellParts.box(ShellParts.account(page))).toEqual(before);
});

for (const width of [1280, 1168, 1167, 390]) {
  test(`at ${width} px there is one of each part, reached by keyboard in order`, async ({
    page,
  }) => {
    await ShellParts.signIn({ page, missionControl });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');

    await expect(ShellParts.navigation(page)).toHaveCount(1);
    await expect(ShellParts.account(page)).toHaveCount(1);
    await expect(ShellParts.needsYou(page)).toHaveCount(1);

    const order = [
      ShellParts.workspace(page),
      ...(await ShellParts.navigation(page).getByRole('link').all()),
      ...(width >= 1168 ? [ShellParts.toggle(page)] : []),
      ShellParts.account(page),
    ];
    for (const part of order) {
      await page.keyboard.press('Tab');
      await expect(part).toBeFocused();
    }

    await page.goto('/settings/profile');
    await expect(
      page.getByRole('main').getByRole('button').first(),
    ).toBeVisible();
    await ShellParts.expectKeyboardOrder(page);
  });
}

test('resizing across 1168 px keeps Needs you in keyboard order, focused and announcing', async ({
  page,
}) => {
  const briefing = new BriefingDriver({ page, missionControl });
  await ShellParts.signIn({ page, missionControl });
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/scenario?name=empty`,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/settings/profile');
  await briefing.listening();
  await ShellParts.expectKeyboardOrder(page);

  for (const width of [1167, 1168]) {
    await ShellParts.needsYou(page).focus();
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(() =>
        ShellParts.needsYou(page).evaluate(
          (button) => button.closest('.sidebar') !== null,
        ),
      )
      .toBe(width >= 1168);
    await expect(ShellParts.needsYou(page)).toBeFocused();
    await ShellParts.expectKeyboardOrder(page);
  }

  await page.setViewportSize({ width: 390, height: 800 });
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/open?item=outbox`,
  );
  await expect(page.locator('.needs-you [aria-live="polite"]')).toHaveText(
    '1 waiting',
  );
});

test('an open Needs you panel stays open across 1168 px', async ({ page }) => {
  await ShellParts.signIn({ page, missionControl });
  await page.request.post(
    `${missionControl}/api/needs-you/__stub/scenario?name=empty`,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?needsYou=open');
  const panel = page.getByRole('dialog', { name: 'Needs you' });
  await expect(panel).toBeVisible();

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await ShellParts.expectInsideWindow(page, panel);
    await expect(ShellParts.needsYou(page)).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  }
});

for (const width of [1168, 1280]) {
  test(`at ${width} px content wider than the page scrolls in its own box`, async ({
    page,
  }) => {
    await ShellParts.signIn({ page, missionControl });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(ShellParts.account(page)).toBeVisible();

    await page.getByRole('main').evaluate((main) => {
      const box = document.createElement('div');
      box.style.overflowX = 'auto';
      const line = document.createElement('pre');
      line.textContent = 'log line '.repeat(500);
      box.append(line);
      main.append(box);
    });

    expect(await ShellParts.scrollsSideways(page)).toBe(false);
    expect(
      (await ShellParts.box(page.getByRole('main'))).right,
    ).toBeLessThanOrEqual(width);
  });
}

test('the pull to refresh spinner is centred on the content beside the sidebar', async ({
  page,
}) => {
  await ShellParts.signIn({ page, missionControl });
  await page.goto('/');
  for (const { width, centre } of [
    { width: 1280, centre: 752 },
    { width: 1167, centre: 583.5 },
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => {
        const box = await page.locator('.indicator').boundingBox();
        return (box?.x ?? 0) + (box?.width ?? 0) / 2;
      })
      .toBeCloseTo(centre, 0);
  }
});

test('signed out, the sidebar offers the links and Sign in', async ({
  page,
}) => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.setViewportSize({ width: 1168, height: 800 });
  await page.goto('/');

  const sidebar = await ShellParts.box(ShellParts.sidebar(page));
  expect(sidebar).toMatchObject({ x: 0, width: 224, height: 800 });
  await expect(ShellParts.navigation(page)).toBeVisible();
  const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
  expect((await ShellParts.box(signIn)).right).toBeLessThanOrEqual(
    sidebar.right,
  );
});
