import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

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

test('a bench that has not reported its OS says so and still takes additions', async () => {
  const bench = Section.bench('New bench');
  await expect(bench).toContainText('hasn’t told Dash which operating system');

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

test('a harness that is behind offers Update on a bench paired for updates, a current one does not, and asking shows it pending', async () => {
  const harnesses = Section.bench('Studio Mac').getByRole('list', {
    name: 'Harnesses on Studio Mac',
  });
  const claude = harnesses
    .getByRole('listitem')
    .filter({ hasText: 'Claude Code' });
  await expect(claude).toContainText('2.1.0');
  await expect(claude).toContainText('2.2.0 available');
  await expect(claude.getByRole('button', { name: /^Update/u })).toBeVisible();
  const codex = harnesses.getByRole('listitem').filter({ hasText: 'Codex' });
  await expect(codex).toContainText('Up to date');
  await expect(codex.getByRole('button', { name: /^Update/u })).toHaveCount(0);

  await claude.getByRole('button', { name: /^Update/u }).click();

  await expect(claude).toContainText('Update requested');
  await expect(claude.getByRole('button', { name: /^Update/u })).toHaveCount(0);
});

test('a bench paired without the update permission shows versions and no Update button', async () => {
  const bench = Section.bench('New bench');

  await expect(bench).toContainText('2.2.0 available');
  await expect(bench).toContainText('wasn’t paired with permission to update');
  await expect(bench.getByRole('button', { name: /^Update/u })).toHaveCount(0);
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
    bench.getByRole('button', { name: /^Update/u }).first(),
  ];
  for (const control of controls) {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});
