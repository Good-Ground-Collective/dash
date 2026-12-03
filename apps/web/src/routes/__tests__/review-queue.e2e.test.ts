import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { phone, TapTargets } from './support/layout/tap-targets.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;

const firstPull = /Drop the legacy export job/u;

/** The review queue on the GitHub page. */
class Queue {
  static group(name: string): ReturnType<Page['getByRole']> {
    return page.getByRole('region', { name, exact: true });
  }

  static selected(): ReturnType<Page['locator']> {
    return page.locator('[aria-current="true"]');
  }

  static selectedLink(): ReturnType<Page['locator']> {
    return page.locator('[aria-current="true"] a');
  }

  /** Presses j and shows the first row is selected, so the keys are known to be live. */
  static async selectFirst(): Promise<void> {
    await page.keyboard.press('j');
    await expect(Queue.selected()).toHaveCount(1);
    await expect(Queue.selected()).toContainText('Drop the legacy export job');
  }

  /** Adds an element to the page, as an overlay would be. */
  static async inject(html: string): Promise<void> {
    await page.evaluate((markup) => {
      document.body.insertAdjacentHTML('beforeend', markup);
    }, html);
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await page.request.post(
    `${missionControl}/integrations/github/__stub/feed?name=populated`,
  );
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/github?tab=review');
  await expect(Queue.group('Needs a human')).toBeVisible();
  await page.locator('.queue[data-ready]').waitFor();
});

test('rows link to the Dash pull request view, with the reason under the title', async () => {
  const link = page.getByRole('link', { name: firstPull });
  await expect(link).toHaveAttribute(
    'href',
    '/github/pulls/acme-labs%2Fapi%2Fpull%2F405',
  );
  await expect(link).not.toHaveAttribute('target', '_blank');
  await expect(link).toContainText('Checks failing');
  await expect(Queue.group('Needs a human')).toContainText('1 check failing');
  await expect(Queue.group('Bot approved / skim')).not.toContainText(
    'Checks failing',
  );
  await expect(page.locator('body')).not.toContainText('Rows open on GitHub');
});

test('clicking a row opens the Dash pull request view', async () => {
  await page.getByRole('link', { name: firstPull }).click();

  await expect(page).toHaveURL(
    /\/github\/pulls\/acme-labs%2Fapi%2Fpull%2F405$/u,
  );
});

test('the failing-checks pill still opens the check modal', async () => {
  await page.getByRole('button', { name: /1 check failing/u }).click();

  await expect(
    page.getByRole('dialog', { name: 'Failing checks' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/tab=review/u);
});

test('a hovered row keeps its size chip outlined and filled apart from the row', async () => {
  const row = page
    .getByRole('listitem')
    .filter({ hasText: 'Drop the legacy export job' })
    .locator('.row');
  const chip = row
    .locator('[data-part="status-badge"]')
    .filter({ hasText: 'files' });
  await row.hover();

  await expect(chip).toHaveCSS('border-top-width', '1px');
  const rowFill = await row.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  await expect(chip).not.toHaveCSS('background-color', rowFill);
});

test('j and k move the selection across groups, and Enter opens the selected pull request', async () => {
  await expect(Queue.selected()).toHaveCount(0);

  await page.keyboard.press('j');
  await expect(Queue.selected()).toContainText('Drop the legacy export job');
  await expect(Queue.selectedLink()).toBeFocused();
  await page.keyboard.press('j');
  await expect(Queue.selected()).toContainText('Rotate the staging deploy key');
  await expect(Queue.selectedLink()).toBeFocused();
  await page.keyboard.press('j');
  await expect(Queue.selected()).toContainText('Rate-limit the public search');
  await expect(
    Queue.group('Bot approved / skim').locator('[aria-current="true"]'),
  ).toHaveCount(1);
  await page.keyboard.press('k');
  await expect(Queue.selected()).toContainText('Rotate the staging deploy key');
  await page.keyboard.press('k');
  await expect(Queue.selected()).toContainText('Drop the legacy export job');
  await expect(Queue.selectedLink()).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(
    /\/github\/pulls\/acme-labs%2Fapi%2Fpull%2F405$/u,
  );
  await page.goBack();
  await expect(page).toHaveURL(/\/github\?tab=review$/u);
});

test('o opens the selected pull request on GitHub in a new tab', async () => {
  await Queue.selectFirst();
  await page
    .context()
    .route('https://github.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: 'GitHub' }),
    );
  const opened = page.context().waitForEvent('page');
  await page.keyboard.press('o');

  const tab = await opened;
  await tab.waitForURL('https://github.com/acme-labs/api/pull/405');
  await tab.close();
  await expect(page).toHaveURL(/tab=review/u);
});

test('keys are ignored with a modifier and while a dialog is open', async () => {
  await Queue.selectFirst();
  await page.keyboard.press('Shift+J');
  await page.keyboard.press('Control+j');
  await expect(Queue.selected()).toContainText('Drop the legacy export job');

  await page.getByRole('button', { name: /1 check failing/u }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('j');
  await page.keyboard.press('Escape');
  await expect(Queue.selected()).toContainText('Drop the legacy export job');
});

test('a closed dialog does not stop j moving the selection', async () => {
  await Queue.inject('<dialog id="probe-closed">Closed</dialog>');
  await expect(page.locator('#probe-closed')).toBeHidden();

  await Queue.selectFirst();
});

test('an open dialog element or menu stops j moving the selection', async () => {
  await Queue.selectFirst();
  await page.keyboard.press('j');
  await expect(Queue.selected()).toContainText('Rotate the staging deploy key');

  await Queue.inject('<dialog id="probe-open" open>Open</dialog>');
  await page.keyboard.press('k');
  await expect(Queue.selected()).toContainText('Rotate the staging deploy key');
  await page.evaluate(() => {
    document.querySelector('#probe-open')?.remove();
  });

  await Queue.inject('<div id="probe-menu" role="menu"></div>');
  await page.keyboard.press('k');
  await expect(Queue.selected()).toContainText('Rotate the staging deploy key');
  await page.evaluate(() => {
    document.querySelector('#probe-menu')?.remove();
  });

  await page.keyboard.press('k');
  await expect(Queue.selected()).toContainText('Drop the legacy export job');
});

test('typing j in a text field does not move the selection', async () => {
  await Queue.selectFirst();
  await page.evaluate(() => {
    const field = document.createElement('input');
    field.id = 'probe';
    document.body.append(field);
  });
  await page.locator('#probe').focus();
  await page.keyboard.type('jk');

  await expect(Queue.selected()).toContainText('Drop the legacy export job');
  await expect(page.locator('#probe')).toHaveValue('jk');
});

test('on a phone a tap opens the Dash pull request view, with no sideways scroll', async () => {
  await page.setViewportSize(phone);
  await page.goto('/github?tab=review');

  expect(await Queue.overflow()).toBeLessThanOrEqual(0);
  const link = page.getByRole('link', { name: firstPull });
  await TapTargets.expectHitAreaTallEnough(link);
  await TapTargets.expectTallEnough(
    page.getByRole('button', { name: /1 check failing/u }),
  );
  await link.click();

  await expect(page).toHaveURL(
    /\/github\/pulls\/acme-labs%2Fapi%2Fpull%2F405$/u,
  );
});
