import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const firstValue = 'fake-claude-token-first-value-a1b2';
const secondValue = 'fake-claude-token-second-value-c3d4';

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Finds the pieces of Settings → Claude tokens and arranges its stub. */
class Section {
  static async open(stubs: string[] = []): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
    for (const stub of stubs) await Section.arrange(stub);
    await Section.visit();
  }

  static async arrange(stub: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/claude-tokens/__stub/${stub}`,
    );
  }

  static async visit(): Promise<void> {
    await page.goto('/settings/claude-tokens');
    await page.waitForLoadState('networkidle');
  }

  static row(label: string) {
    return page
      .getByRole('list', { name: 'Claude tokens' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: label, exact: true }) });
  }

  static async add(props: { label: string; value: string }): Promise<void> {
    const form = page.getByRole('form', { name: 'Add a Claude token' });
    await form.getByLabel('Label').fill(props.label);
    await form.getByLabel('Token').fill(props.value);
    await form.getByRole('button', { name: 'Add' }).click();
  }

  static async refuseReplace(status: number): Promise<void> {
    await page.route('**/api/claude-tokens/*/value', (route) =>
      route.fulfill({ status, json: { code: 'REFUSED', message: 'REFUSED' } }),
    );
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
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('adds a token, then shows only its last four characters', async () => {
  await Section.open();
  const field = page.getByLabel('Token', { exact: true });
  await expect(field).toHaveAttribute('type', 'password');
  const posted = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/claude-tokens',
  );

  await Section.add({ label: 'Laptop', value: firstValue });

  expect((await posted).postDataJSON()).toEqual({
    label: 'Laptop',
    token: firstValue,
  });
  await expect(Section.row('Laptop')).toContainText('…a1b2');
  await expect(field).toHaveValue('');
  await page.reload();
  await expect(Section.row('Laptop')).toContainText('…a1b2');
  expect(await page.content()).not.toContain(firstValue);
});

test('renames a token', async () => {
  await Section.open();
  await Section.add({ label: 'Laptop', value: firstValue });
  await page.getByRole('button', { name: 'Rename Laptop' }).click();
  const field = Section.row('Laptop').getByLabel('Label');
  await expect(field).toHaveValue('Laptop');

  await field.fill('Desk');
  await Section.row('Laptop').getByRole('button', { name: 'Save' }).click();

  await expect(Section.row('Desk')).toContainText('…a1b2');
  await expect(page.getByRole('button', { name: 'Rename Desk' })).toBeFocused();
});

test('marks a broken token until its value is replaced', async () => {
  await Section.open();
  await Section.add({ label: 'Laptop', value: firstValue });
  await expect(Section.row('Laptop')).toBeVisible();
  await expect(Section.row('Laptop').getByText('Broken')).toBeHidden();
  await Section.arrange('break?lastFour=a1b2');
  await Section.visit();
  await expect(Section.row('Laptop').getByText('Broken')).toBeVisible();

  await page.getByRole('button', { name: 'Replace Laptop' }).click();
  const field = Section.row('Laptop').getByLabel('New token');
  await expect(field).toHaveAttribute('type', 'password');
  await field.fill(secondValue);
  const put = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      /\/api\/claude-tokens\/[^/]+\/value$/u.test(request.url()),
  );
  await Section.row('Laptop').getByRole('button', { name: 'Save' }).click();

  expect((await put).postDataJSON()).toEqual({ token: secondValue });
  await expect(Section.row('Laptop')).toContainText('…c3d4');
  await expect(Section.row('Laptop').getByText('Broken')).toBeHidden();
  expect(await page.content()).not.toContain(secondValue);
});

test('marks the replacement input invalid only when the refusal names it', async () => {
  await Section.open();
  await Section.add({ label: 'Laptop', value: firstValue });
  await page.getByRole('button', { name: 'Replace Laptop' }).click();
  const row = Section.row('Laptop');
  const field = row.getByLabel('New token');
  const save = row.getByRole('button', { name: 'Save' });
  await field.fill(secondValue);

  await Section.refuseReplace(500);
  await save.click();

  await expect(row.getByRole('alert')).toHaveText(
    'Dash couldn’t save that. Try again.',
  );
  await expect(field).toHaveAttribute('aria-invalid', 'false');

  await page.unrouteAll();
  await Section.refuseReplace(400);
  await save.click();

  await expect(row.getByRole('alert')).toHaveText('That isn’t a Claude token.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await page.unrouteAll();
});

test('marks the label input invalid when a rename leaves it blank', async () => {
  await Section.open();
  await Section.add({ label: 'Laptop', value: firstValue });
  await page.getByRole('button', { name: 'Rename Laptop' }).click();
  const row = Section.row('Laptop');
  const field = row.getByLabel('Label');

  await field.fill('   ');
  await row.getByRole('button', { name: 'Save' }).click();

  await expect(row.getByRole('alert')).toHaveText('Enter a label.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
});

test('asks before removing a token', async () => {
  await Section.open();
  await Section.add({ label: 'Laptop', value: firstValue });
  await page.getByRole('button', { name: 'Remove Laptop' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(Section.row('Laptop')).toBeVisible();

  await page.getByRole('button', { name: 'Remove Laptop' }).click();
  await dialog.getByRole('button', { name: 'Remove token' }).click();

  await expect(Section.row('Laptop')).toBeHidden();
  await expect(page.getByText('No tokens')).toBeVisible();
});

test('names the agents a token is lent to', async () => {
  await Section.open(['scenario?name=lent']);

  const agents = page.getByRole('list', {
    name: 'Agents Night shift laptop is lent to',
  });

  await expect(agents.getByRole('listitem')).toHaveText([
    'Release captain',
    'Night reviewer',
  ]);
});

test('a server that can’t keep tokens shows an unavailable state with no add form', async () => {
  await Section.open(['scenario?name=unavailable']);

  await Section.add({ label: 'Laptop', value: firstValue });

  await expect(page.getByText('Claude tokens are unavailable.')).toBeVisible();
  await expect(
    page.getByRole('form', { name: 'Add a Claude token' }),
  ).toBeHidden();
});

test('fits a 390px phone, listing and editing', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await Section.open(['scenario?name=lent']);
  await expect(Section.row('Night shift laptop')).toBeVisible();
  expect(await Section.overflow()).toBe(0);
  const row = Section.row('Night shift laptop');
  const pill = await row.getByText('Broken').boundingBox();
  const remove = await row
    .getByRole('button', { name: /^Remove/u })
    .boundingBox();
  expect(pill?.y).toBeGreaterThan(remove?.y ?? Infinity);
  expect(pill?.x).toBeLessThan(remove?.x ?? 0);

  await page
    .getByRole('button', { name: 'Replace Night shift laptop' })
    .click();

  await expect(page.getByLabel('New token')).toBeVisible();
  expect(await Section.overflow()).toBe(0);
});
