import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone } from './support/layout/tap-targets.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';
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

test('the menu lists your workspaces with the active one marked, and no New workspace yet', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'two-workspaces' });
  await expect(page.getByRole('link', { name: 'Dash' })).toHaveCount(0);

  await ShellParts.workspace(page).click();

  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Good Ground Collective',
    'ThinkLP Staging',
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

for (const mode of ['light', 'dark']) {
  for (const { name, viewport } of [
    { name: 'desktop', viewport: desktop },
    { name: '390', viewport: phone },
  ]) {
    test(`the Agents page says only that there is no active workspace, ${mode} ${name}`, async ({
      page,
    }, testInfo) => {
      await ShellParts.signIn({ page, missionControl });
      for (const stub of [
        '/api/workspaces/__stub/scenario?name=no-active-workspace',
        '/api/agents/__stub/scenario?name=no-active-workspace',
      ]) {
        await page.request.post(`${missionControl}${stub}`);
      }
      await page.request.post(`${missionControl}/api/auth/appearance/update`, {
        data: { theme: 'characters', mode },
      });
      await page.setViewportSize(viewport);
      await page.goto('/agents');
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);

      const notice = page
        .getByRole('status')
        .filter({ hasText: 'No active workspace' });
      await expect(notice).toHaveText('No active workspace');
      await ScreenShot.attachWindow({
        page,
        name: `agents-no-active-workspace-${name}-${mode}.png`,
        testInfo,
      });
    });
  }
}

test('the Agents page still says a failed read did not load', async ({
  page,
}) => {
  await ShellParts.signIn({ page, missionControl });
  await page.request.post(
    `${missionControl}/api/agents/__stub/scenario?name=unreadable`,
  );
  await page.goto('/agents');

  const notice = page.getByRole('status').filter({ hasText: 'didn’t load' });
  await expect(notice).toContainText('Agent sessions didn’t load');
  await expect(notice).toContainText(
    'Mission Control didn’t send them. Reload to try again',
  );
  await expect(page.getByText('No active workspace')).toHaveCount(0);
});

test('when the workspaces can’t be listed the shell keeps the Dash link', async ({
  page,
}) => {
  await Switching.open(page, { scenario: 'unavailable' });

  await expect(page.getByRole('link', { name: 'Dash' })).toBeVisible();
  await expect(ShellParts.account(page)).toBeVisible();
  await expect(ShellParts.workspace(page)).toHaveCount(0);
});

test('signed out, the top left is the Dash link', async ({ page }) => {
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.goto('/');

  await expect(page.getByRole('link', { name: 'Dash' })).toBeVisible();
  await expect(page.locator('.workspace-trigger')).toHaveCount(0);
});
