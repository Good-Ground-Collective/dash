import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ShellParts } from './support/shell/shell-parts.ts';
import { SidebarChoiceSetup } from './support/shell/sidebar-choice-setup.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let missionControl = '';

/** The menu's steps, against the stub's workspaces. */
class Switching {
  static async open(
    page: Page,
    props: { scenario: string; path?: string; expanded?: boolean },
  ): Promise<void> {
    if (props.expanded !== false) await SidebarChoiceSetup.expanded(page);
    await ShellParts.signIn({ page, missionControl });
    await page.request.post(
      `${missionControl}/api/workspaces/__stub/scenario?name=${props.scenario}`,
    );
    await page.goto(props.path ?? '/');
    await page.waitForLoadState('networkidle');
  }

  /** Marks the document, so a later full page load shows as the mark being gone. */
  static async markDocument(page: Page): Promise<void> {
    await page.evaluate(() => {
      document.body.dataset['before'] = 'switch';
    });
  }

  /** Switches, answering the page load that follows with nothing, so the old document stays. */
  static async switchAndStay(page: Page, row: Locator): Promise<void> {
    await page.route(
      (url) => url.pathname === '/',
      (route) => route.fulfill({ status: 204 }),
    );
    const held = page.waitForResponse((response) =>
      response.request().isNavigationRequest(),
    );
    await row.click();
    await held;
    await page.unrouteAll();
  }

  /** Sends the document `pageshow`, and says whether that started a navigation. */
  static showDocument(page: Page, persisted: boolean): Promise<boolean> {
    return page.evaluate((persisted) => {
      let navigating = false;
      const note = () => {
        navigating = true;
      };
      window.navigation.addEventListener('navigate', note);
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
      window.navigation.removeEventListener('navigate', note);
      return navigating;
    }, persisted);
  }

  static current(page: Page) {
    return page.locator('[aria-current="true"]');
  }
}

test.beforeAll(async ({}, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(desktop);
});

test('the menu lists your workspaces with the active one marked, then New workspace', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces' });
  await expect(page.getByRole('link', { name: 'Dash' })).toHaveCount(0);

  await ShellParts.workspace(page).click();

  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Good Ground Collective',
    'ThinkLP Staging',
    'New workspace',
  ]);
  await expect(Switching.current(page)).toHaveText('Good Ground Collective');
  await ShellParts.expectInsideWindow(page, menu);
});

for (const { from, to } of [
  { from: '/objectives/unknown-objective', to: '/objectives' },
  { from: '/settings/profile', to: '/settings/profile' },
]) {
  test(`switching on ${from} loads ${to} afresh in the other workspace`, async ({
    page,
  }) => {
    await Switching.open(page, { scenario: 'two-workspaces', path: from });
    await Switching.markDocument(page);
    await ShellParts.workspace(page).click();
    const posted = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().endsWith('/api/workspaces/active'),
    );

    await page.getByRole('menuitem', { name: 'ThinkLP Staging' }).click();

    expect((await posted).postDataJSON()).toEqual({
      workspaceId: '22222222-2222-4222-8222-222222222222',
    });
    await expect(
      page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
    ).toBeVisible();
    await expect(page).toHaveURL(to);
    await expect(page.locator('body')).not.toHaveAttribute('data-before');
  });
}

test('switching opens a new live event stream after the switch', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces' });
  const sent: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === '/api/workspaces/active') sent.push('switch');
    if (pathname === '/events') sent.push('stream');
  });
  await ShellParts.workspace(page).click();

  await page.getByRole('menuitem', { name: 'ThinkLP Staging' }).click();

  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
  await expect.poll(() => sent).toEqual(['switch', 'stream']);
});

test('another tab loads the new workspace once its stream ends and reopens', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces' });
  const other = await page.context().newPage();
  const stream = other.waitForResponse((response) =>
    response.url().endsWith('/events'),
  );
  await other.goto('/');
  await stream;
  await other.waitForLoadState('networkidle');
  await Switching.markDocument(other);
  await ShellParts.workspace(page).click();
  await page.getByRole('menuitem', { name: 'ThinkLP Staging' }).click();
  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
  await expect(
    other.getByRole('button', { name: 'Workspace, Good Ground Collective' }),
  ).toBeVisible();

  await page.request.post(`${missionControl}/briefing/__stub/drop`);

  await expect(
    other.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
  await expect(other.locator('body')).toHaveAttribute('data-before');
});

test('picking the active workspace closes the menu and switches nothing', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces' });
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/workspaces/active')) {
      posts.push(request.method());
    }
  });
  await ShellParts.workspace(page).click();

  await page.getByRole('menuitem', { name: 'Good Ground Collective' }).click();

  await expect(page.getByRole('menu')).toBeHidden();
  expect(posts).toEqual([]);
});

test('the keyboard opens the menu and switches', async ({ page }) => {
  await Switching.open(page, { scenario: 'two-workspaces' });

  await ShellParts.workspace(page).press('Enter');
  await expect(
    page.getByRole('menuitem', { name: 'Good Ground Collective' }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
});

test('a refused switch says so and stays put', async ({ page }) => {
  await Switching.open(page, { scenario: 'switch-refused' });
  await ShellParts.workspace(page).click();

  await page.getByRole('menuitem', { name: 'ThinkLP Staging' }).click();

  await expect(page.getByRole('menu').getByRole('alert')).toHaveText(
    'Couldn’t switch workspace.',
  );
  await expect(Switching.current(page)).toHaveText('Good Ground Collective');
});

test('on a phone the menu is a bottom sheet, and switching loads the page', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces' });
  await page.setViewportSize(phone);
  expect(await ShellParts.scrollsSideways(page)).toBe(false);

  await ShellParts.workspace(page).click();
  const sheet = page.getByRole('dialog', { name: 'Workspaces' });
  await ShellParts.expectInsideWindow(page, sheet);
  const box = await ShellParts.box(sheet);
  expect(box).toMatchObject({ x: 0, width: phone.width });
  expect(box.bottom).toBe(phone.height);
  await expect(Switching.current(page)).toHaveText('Good Ground Collective');

  await sheet.getByRole('button', { name: 'ThinkLP Staging' }).click();

  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
});

for (const { surface, viewport, role } of [
  { surface: 'desktop menu', viewport: desktop, role: 'menuitem' },
  { surface: 'phone sheet', viewport: phone, role: 'button' },
] as const) {
  test(`a document left by a switch on the ${surface} loads again when it is restored`, async ({
    page,
  }) => {
    await Switching.open(page, { scenario: 'two-workspaces' });
    await page.setViewportSize(viewport);
    expect(await Switching.showDocument(page, true)).toBe(false);
    await ShellParts.workspace(page).click();
    await Switching.switchAndStay(
      page,
      page.getByRole(role, { name: 'ThinkLP Staging' }),
    );
    await Switching.markDocument(page);
    expect(await Switching.showDocument(page, false)).toBe(false);

    expect(await Switching.showDocument(page, true)).toBe(true);

    await expect(page.locator('body')).not.toHaveAttribute('data-before');
    await expect(
      page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
    ).toBeVisible();
  });
}

test('collapsed, one button shows the initial, its name in a tooltip and the menu', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces', expanded: false });
  const trigger = ShellParts.workspace(page);
  const tooltip = page.locator('.sidebar-tooltip');
  await expect(trigger.locator('.tile')).toHaveText('G');
  await expect(trigger.locator('.chevron')).toBeHidden();

  await trigger.hover();
  await expect(tooltip).toHaveText('Good Ground Collective');

  await trigger.click();
  const menu = page.getByRole('menu');
  await ShellParts.expectInsideWindow(page, menu);
  await expect(tooltip).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('someone acting in none of their workspaces can pick one', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'no-active-workspace' });

  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  await expect(Switching.current(page)).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'ThinkLP Staging' }).click();

  await expect(
    page.getByRole('button', { name: 'Workspace, ThinkLP Staging' }),
  ).toBeVisible();
});

test('when the workspaces can’t be listed the shell keeps the Dash link', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'unavailable' });

  await expect(page.getByRole('link', { name: 'Dash' })).toBeVisible();
  await expect(ShellParts.account(page)).toBeVisible();
  await expect(page.locator('.workspace-trigger')).toHaveCount(0);
});

test('someone with no workspaces can still make one from the menu', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'no-workspaces' });

  await expect(ShellParts.account(page)).toBeVisible();
  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['New workspace']);
});

test('signed out, the top left is the Dash link', async ({ page }) => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.goto('/');

  await expect(page.getByRole('link', { name: 'Dash' })).toBeVisible();
  await expect(page.locator('.workspace-trigger')).toHaveCount(0);
});
