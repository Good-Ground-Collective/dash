import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { CollapsedSidebar } from './support/shell/collapsed-sidebar.ts';
import { ShellParts } from './support/shell/shell-parts.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

let missionControl = '';

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

for (const theme of ['characters', 'disciplined']) {
  for (const mode of ['light', 'dark']) {
    test(`someone who never chose gets the collapsed sidebar, in ${theme} ${mode}`, async ({
      page,
    }) => {
      await ShellParts.signIn({ page, missionControl });
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme, mode },
      });
      await CollapsedSidebar.crowd(page, missionControl, 2, 0);
      await page.setViewportSize({ width: 1168, height: 800 });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);

      await CollapsedSidebar.expectWidth(page, 68);
      await expect(page.locator('.workspace-trigger .tile')).toHaveText('G');
      const links = ShellParts.navigation(page).getByRole('link');
      await expect(links).toHaveText([
        'Home',
        'Objectives',
        'Tasks',
        'Agents',
        'Artifacts',
        'GitHub',
        'Benches',
      ]);
      for (const link of await links.all()) {
        expect(await ShellParts.box(link)).toMatchObject({
          x: 12,
          width: 44,
          height: 44,
        });
        await expect(link.locator('.shell-icon')).toBeVisible();
      }
      for (const part of [
        ShellParts.workspace(page),
        ShellParts.toggle(page),
        ShellParts.account(page),
        ShellParts.needsYou(page),
      ]) {
        expect(await ShellParts.box(part)).toMatchObject({
          x: 12,
          width: 44,
          height: 44,
        });
      }
      await expect(CollapsedSidebar.badge(page)).toHaveText('2');
      await expect(CollapsedSidebar.badge(page)).toHaveCSS(
        'background-color',
        await CollapsedSidebar.warnColour(page),
      );
    });
  }
}

for (const theme of ['characters', 'disciplined']) {
  test(`expanding and collapsing moves the page over and leaves the icons where they were, in ${theme}`, async ({
    page,
  }) => {
    await CollapsedSidebar.open(page, missionControl);
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: { theme, mode: 'light' },
    });
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const toggle = ShellParts.toggle(page);
    await expect(toggle).toHaveAccessibleName('Expand sidebar');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const before = await CollapsedSidebar.anchors(page);

    await toggle.click();
    await CollapsedSidebar.expectWidth(page, 224);
    await expect(toggle).toHaveAccessibleName('Collapse sidebar');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await CollapsedSidebar.anchors(page)).toEqual(before);
    await expect(
      ShellParts.navigation(page).getByRole('link', { name: 'Tasks' }),
    ).toHaveText('Tasks');

    await toggle.click();
    await CollapsedSidebar.expectWidth(page, 68);
    expect(await CollapsedSidebar.anchors(page)).toEqual(before);
  });
}

test('the choice survives a reload and the server renders it', async ({
  page,
}) => {
  await CollapsedSidebar.open(page, missionControl);
  expect(await (await page.request.get('/')).text()).toContain(
    'data-sidebar="collapsed"',
  );

  await ShellParts.toggle(page).click();
  expect(await (await page.request.get('/')).text()).toContain(
    'data-sidebar="expanded"',
  );
  await page.reload();
  await page.waitForLoadState('networkidle');
  await CollapsedSidebar.expectWidth(page, 224);

  await ShellParts.toggle(page).click();
  await page.reload();
  await CollapsedSidebar.expectWidth(page, 68);
});

test('a client navigation keeps the choice when the browser stored no cookie', async ({
  page,
}) => {
  await CollapsedSidebar.open(page, missionControl);
  await ShellParts.toggle(page).click();
  await page.context().clearCookies({ name: 'dash-sidebar' });

  await ShellParts.navigation(page)
    .getByRole('link', { name: 'Tasks' })
    .click();

  await expect(page).toHaveURL(/\/tasks$/u);
  await CollapsedSidebar.expectWidth(page, 224);
});

test('hovering or tabbing to a part shows its name beside the sidebar, and Escape hides it', async ({
  page,
}) => {
  await CollapsedSidebar.open(page, missionControl);
  const tooltip = CollapsedSidebar.tooltip(page);

  for (const { part, name } of [
    {
      part: ShellParts.navigation(page).getByRole('link', {
        name: 'Objectives',
      }),
      name: 'Objectives',
    },
    { part: ShellParts.toggle(page), name: 'Expand sidebar' },
    { part: ShellParts.needsYou(page), name: 'Needs you' },
  ]) {
    await part.hover();
    await expect(tooltip).toHaveText(name);
    await ShellParts.expectInsideWindow(page, tooltip);
    expect((await ShellParts.box(tooltip)).x).toBeGreaterThan(
      (await ShellParts.box(part)).right,
    );
    expect(
      await tooltip.evaluate((tip) => tip.scrollWidth - tip.clientWidth),
    ).toBe(0);
    await page.keyboard.press('Escape');
    await expect(tooltip).toBeHidden();
    await page.mouse.move(700, 400);
  }

  await page.keyboard.press('Tab');
  await expect(tooltip).toHaveText('Good Ground Collective');
  await page.keyboard.press('Tab');
  await expect(tooltip).toHaveText('Home');
  await page.keyboard.press('Escape');
  await expect(tooltip).toBeHidden();
});

for (const { width, expand } of [
  { width: 1168, expand: true },
  { width: 1167, expand: false },
]) {
  test(`at ${width} px ${expand ? 'expanded' : 'in the top bar'} no name pops up`, async ({
    page,
  }) => {
    await CollapsedSidebar.open(page, missionControl, { width, height: 800 });
    if (expand) await ShellParts.toggle(page).click();

    await ShellParts.navigation(page)
      .getByRole('link', { name: 'Tasks' })
      .hover();
    await ShellParts.needsYou(page).hover();
    await page.keyboard.press('Tab');

    await expect(CollapsedSidebar.tooltip(page)).toHaveCount(0);
  });
}

test('below 1168 px there are no icons and no expand button', async ({
  page,
}) => {
  await CollapsedSidebar.open(page, missionControl, {
    width: 1167,
    height: 800,
  });

  await expect(CollapsedSidebar.icons(page)).toHaveCount(0);
  await expect(page.locator('.workspace-trigger .tile')).toBeHidden();
  await expect(ShellParts.toggle(page)).toBeHidden();
  await expect(page.locator('.workspace-name')).toHaveText(
    'Good Ground Collective',
  );
});

test('collapsed, the keyboard goes from the workspace to Needs you and then the page', async ({
  page,
}) => {
  await CollapsedSidebar.open(
    page,
    missionControl,
    { width: 1280, height: 800 },
    '/settings/profile',
  );

  for (const part of [
    ShellParts.workspace(page),
    ...(await ShellParts.navigation(page).getByRole('link').all()),
    ShellParts.toggle(page),
    ShellParts.account(page),
    ShellParts.needsYou(page),
  ]) {
    await page.keyboard.press('Tab');
    await expect(part).toBeFocused();
  }
  await ShellParts.expectKeyboardOrder(page);
});

test('collapsed, Needs you shows a count, a quiet dot or nothing', async ({
  page,
}) => {
  await CollapsedSidebar.open(page, missionControl);
  const needsYou = ShellParts.needsYou(page);

  for (const {
    waiting,
    toLookAt,
    name,
    counted,
    dotted,
  } of CollapsedSidebar.NEEDS_YOU_STATES) {
    await CollapsedSidebar.crowd(page, missionControl, waiting, toLookAt);
    await page.reload();
    await page.waitForLoadState('networkidle');

    await expect(needsYou).toHaveAccessibleName(name);
    if (counted) {
      await expect(CollapsedSidebar.badge(page)).toBeVisible();
      await expect(CollapsedSidebar.badge(page)).toHaveText(String(waiting));
    } else {
      await expect(CollapsedSidebar.badge(page)).toBeHidden();
    }
    expect(await CollapsedSidebar.quietDot(page)).toBe(dotted ? '""' : 'none');
  }
});

test('collapsed, Away is a dot on the account button that is still announced', async ({
  page,
}) => {
  await CollapsedSidebar.open(page, missionControl);
  const before = await ShellParts.box(ShellParts.account(page));

  await ShellParts.account(page).click();
  await page.getByRole('menuitemcheckbox', { name: /I'm away/u }).click();
  await expect(ShellParts.pill(page)).toHaveText('Away');
  await page.keyboard.press('Escape');

  expect(await ShellParts.box(ShellParts.account(page))).toEqual(before);
  const dot = await ShellParts.box(ShellParts.pill(page));
  expect(dot).toMatchObject({ width: 12, height: 12 });
  expect(dot.x).toBeGreaterThan(before.x + before.width / 2);
  expect(dot.y).toBeGreaterThan(before.y + before.height / 2);
  expect(dot.right).toBeLessThanOrEqual(before.right);

  await ShellParts.toggle(page).click();
  await CollapsedSidebar.expectWidth(page, 224);
  expect(
    (await ShellParts.box(ShellParts.pill(page))).x,
  ).toBeGreaterThanOrEqual(before.right);
});

for (const height of [800, 360]) {
  test(`collapsed in a ${height} px tall window, the menu and the panel open inside it`, async ({
    page,
  }) => {
    await CollapsedSidebar.open(page, missionControl, { width: 1280, height });

    await ShellParts.expectInsideWindow(page, ShellParts.toggle(page));
    await ShellParts.expectInsideWindow(page, ShellParts.needsYou(page));
    await ShellParts.account(page).click();
    await ShellParts.expectInsideWindow(page, page.getByRole('menu'));
    await page.keyboard.press('Escape');
    await ShellParts.needsYou(page).click();
    await ShellParts.expectInsideWindow(
      page,
      page.getByRole('dialog', { name: 'Needs you' }),
    );
  });
}

for (const { motion, duration } of [
  { motion: 'no-preference', duration: '0.18s' },
  { motion: 'reduce', duration: '0s' },
] as const) {
  test(`with motion set to ${motion} the width changes over ${duration}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await CollapsedSidebar.open(page, missionControl);

    await expect(page.locator('.shell')).toHaveCSS(
      'transition-duration',
      duration,
    );
  });
}

test('signed out, Sign in fits the collapsed sidebar', async ({ page }) => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.setViewportSize({ width: 1168, height: 800 });
  await page.goto('/');

  await CollapsedSidebar.expectWidth(page, 68);
  const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
  expect(await ShellParts.box(signIn)).toMatchObject({ x: 12, width: 44 });
});
