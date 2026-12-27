import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { LinkStyle } from './support/layout/link-style.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** Finds the pieces of Settings → Benches. */
class Section {
  static async open(): Promise<void> {
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
    await page.goto('/settings/benches');
    await page.waitForLoadState('networkidle');
  }

  static bench(name: string) {
    return page.getByRole('region', { name, exact: true });
  }

  static watching(name: string) {
    return Section.bench(name).getByRole('list', {
      name: `Processes ${name} watches`,
    });
  }

  static personalSwitch(name: string) {
    return Section.bench(name).getByRole('switch', {
      name: `Personal bench ${name}`,
    });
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
  await Section.open();
});

test('the sidebar marks Benches current and each bench lists what it watches', async () => {
  await expect(
    page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: 'Benches' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(Section.bench('Studio Mac')).toContainText('macOS');
  await expect(Section.watching('Studio Mac')).toContainText('herdr');
  await expect(Section.watching('Studio Mac')).toContainText('docker');
  await expect(Section.bench('Studio Mac')).toContainText(
    'Every 30 seconds (default)',
  );
});

test('the Benches page link wears the app’s link colour, not the browser’s', async () => {
  await LinkStyle.expectAppInk({
    page,
    link: Section.bench('Studio Mac').getByRole('link', {
      name: /^Benches page/u,
    }),
  });
});

test('removing a default skips it, and watching it again puts it back', async () => {
  await Section.watching('Studio Mac')
    .getByRole('listitem')
    .filter({ hasText: 'docker' })
    .getByRole('button', { name: /Remove/u })
    .click();

  await expect(Section.watching('Studio Mac')).not.toContainText('docker');
  const skipped = Section.bench('Studio Mac').getByRole('list', {
    name: 'Default processes Studio Mac skips',
  });
  await expect(skipped).toContainText('docker');

  await skipped.getByRole('button', { name: /Watch again/u }).click();
  await expect(Section.watching('Studio Mac')).toContainText('docker');
});

test('adding a process marks it as added, and reset goes back to the OS defaults', async () => {
  const bench = Section.bench('Studio Mac');
  await bench.getByLabel('Process name').fill('ollama');
  await bench.getByRole('button', { name: 'Add process' }).click();

  await expect(Section.watching('Studio Mac')).toContainText('ollama');
  await expect(Section.watching('Studio Mac')).toContainText('added');

  await bench.getByRole('button', { name: 'Reset to macOS defaults' }).click();
  await expect(Section.watching('Studio Mac')).not.toContainText('ollama');
  await expect(
    bench.getByRole('button', { name: 'Reset to macOS defaults' }),
  ).toBeDisabled();
});

test('the sampling interval is saved, and emptied it goes back to the default', async () => {
  const bench = Section.bench('Studio Mac');
  await bench.getByLabel('Seconds between samples').fill('10');
  await bench.getByRole('button', { name: 'Save interval' }).click();
  await expect(bench).toContainText('Every 10 seconds');
  await expect(bench).not.toContainText('(default)');

  await bench.getByLabel('Seconds between samples').fill('');
  await bench.getByRole('button', { name: 'Save interval' }).click();
  await expect(bench).toContainText('Every 30 seconds (default)');
});

test('a bench that has not reported its OS still takes additions', async () => {
  const bench = Section.bench('New bench');

  await bench.getByLabel('Process name').fill('ollama');
  await bench.getByRole('button', { name: 'Add process' }).click();

  await expect(Section.watching('New bench')).toContainText('ollama');
  await expect(
    bench.getByRole('button', { name: 'Reset to defaults' }),
  ).toBeEnabled();
});

test('an interval Mission Control refuses shows its error on that bench only', async () => {
  await page.request.post(`${missionControl}/api/benches/__stub/refuse`);

  const bench = Section.bench('Studio Mac');
  await bench.getByLabel('Seconds between samples').fill('15');
  await bench.getByRole('button', { name: 'Save interval' }).click();

  await expect(bench.getByRole('alert')).toContainText('didn’t save that');
  await expect(Section.bench('New bench').getByRole('alert')).toHaveCount(0);
});

test('each panel points to its bench on the Benches page for harness versions and updates, and offers no Update itself', async () => {
  const studio = Section.bench('Studio Mac');

  await expect(studio.getByRole('button', { name: /^Update/u })).toHaveCount(0);
  await expect(
    studio.getByRole('list', { name: /^Harnesses on/u }),
  ).toHaveCount(0);
  await expect(
    studio.getByRole('link', { name: /Benches page/u }),
  ).toHaveAttribute('href', '/benches/studio-mac');
  await expect(
    Section.bench('New bench').getByRole('link', { name: /Benches page/u }),
  ).toHaveAttribute('href', '/benches/new-bench');
});

test('at 390 px the panels reflow without sideways scroll and every control is 44 px', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await Section.open();

  expect(await Section.overflow()).toBeLessThanOrEqual(0);
  const bench = Section.bench('Studio Mac');
  const controls = [
    bench.getByLabel('Process name'),
    bench.getByRole('button', { name: 'Add process' }),
    bench.getByRole('button', { name: 'Save interval' }),
    bench.getByRole('button', { name: /^Remove/u }).first(),
    Section.personalSwitch('Studio Mac'),
  ];
  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test('at 390 px a long unbroken bench name wraps and leaves the switch on screen', async () => {
  const name = 'engineering_team_studio_macbook_pro_16_inch';
  await page.request.post(`${missionControl}/api/benches/__stub/rename`, {
    data: { name },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings/benches');
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => window.scrollTo(0, 0));

  await expect(Section.personalSwitch(name)).toBeInViewport({ ratio: 1 });
  expect(await Section.overflow()).toBeLessThanOrEqual(0);
});

test('the pairer flips the Personal switch, and it persists', async () => {
  const bench = Section.bench('Studio Mac');
  const toggle = Section.personalSwitch('Studio Mac');
  await expect(bench).toContainText('Shared');
  await expect(toggle).not.toBeChecked();
  await expect(Section.personalSwitch('New bench')).toBeChecked();

  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(bench.getByText('Personal', { exact: true })).toBeVisible();

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(toggle).toBeChecked();

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(bench.getByText('Shared', { exact: true })).toBeVisible();
});

test('a bench others have unfinished work on stays Shared and says why on that bench', async () => {
  await page.request.post(
    `${missionControl}/api/benches/__stub/others-working`,
  );
  const bench = Section.bench('Studio Mac');

  await Section.personalSwitch('Studio Mac').click();

  await expect(bench.getByRole('alert')).toHaveText(
    'Others still have unfinished work here',
  );
  await expect(Section.personalSwitch('Studio Mac')).not.toBeChecked();
  await expect(Section.bench('New bench').getByRole('alert')).toHaveCount(0);
});

test('a bench someone else paired shows its pill and no switch', async () => {
  const bench = Section.bench('Linux box');

  await expect(bench.getByText('Shared', { exact: true })).toBeVisible();
  await expect(bench.getByRole('switch')).toHaveCount(0);
});

test('a bench’s own page has the same switch', async () => {
  await page.goto('/benches/studio-mac');
  await page.waitForLoadState('networkidle');
  const toggle = page.getByRole('switch', {
    name: 'Personal bench Studio Mac',
  });

  await toggle.click();

  await expect(toggle).toBeChecked();
});

test('without JavaScript a refused flip on a bench’s own page says why and stays off', async ({
  browser,
  baseURL,
}) => {
  await page.request.post(
    `${missionControl}/api/benches/__stub/others-working`,
  );
  const context = await browser.newContext({
    baseURL: baseURL ?? '',
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const bare = await context.newPage();
  await bare.goto('/benches/studio-mac');
  const toggle = bare.getByRole('switch', {
    name: 'Personal bench Studio Mac',
  });

  await toggle.click();

  await expect(bare.getByRole('alert')).toHaveText(
    'Others still have unfinished work here',
  );
  await expect(toggle).not.toBeChecked();
  await context.close();
});
