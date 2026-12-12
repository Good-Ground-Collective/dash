import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The Benches pages as the person sees them, and the stub's control over what benches report. */
class Benches {
  static card(name: string): Locator {
    return page.getByRole('article').filter({
      has: page.getByRole('heading', { name, exact: true }),
    });
  }

  static matrix(label: string): Locator {
    return page.getByRole('table', { name: label });
  }

  static cell(props: {
    label: string;
    benchId: string;
    harness: string;
  }): Locator {
    return Benches.matrix(props.label).locator(
      `tr[data-bench="${props.benchId}"] td[data-label="${props.harness}"]`,
    );
  }

  static async completeUpdates(): Promise<void> {
    await page.request.post(
      `${missionControl}/api/benches/__stub/complete-update`,
    );
  }

  static async report(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/benches/__stub/report?name=${name}`,
    );
  }

  static async openList(): Promise<void> {
    await page.goto('/benches');
    await briefing.listening();
  }

  static async openBench(benchId: string): Promise<void> {
    await page.goto(`/benches/${benchId}`);
    await briefing.listening();
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  static async expectTapTargets(controls: Locator[]): Promise<void> {
    for (const control of controls) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
});

test.beforeEach(async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the list has a card for each bench with whether it is up and how busy it is', async () => {
  await Benches.openList();

  await expect(page.getByRole('link', { name: 'Benches' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const studio = Benches.card('Studio Mac');
  await expect(studio).toContainText('Online');
  await expect(studio).toContainText('macOS 15.1');
  await expect(studio.getByRole('meter', { name: 'CPU' })).toBeVisible();
  await expect(studio.getByRole('meter', { name: 'Memory' })).toBeVisible();
  await expect(studio.getByRole('meter', { name: 'Disk' })).toBeVisible();
  const running = studio.getByRole('list', { name: 'Running on Studio Mac' });
  await expect(running).toContainText('claude');
  await expect(running).toContainText('herdr');
  await expect(running).not.toContainText('docker');

  const linux = Benches.card('Linux box');
  await expect(linux).toContainText('Offline');
  await expect(linux).toContainText('Linux 6.8');
  await expect(linux).toContainText('No recent sample');

  const fresh = Benches.card('New bench');
  await expect(fresh).toContainText('Never reported');
  await expect(fresh).toContainText('Operating system not reported yet');
});

test('a bench card has a plain edge, not a coloured left border', async () => {
  await Benches.openList();
  const card = Benches.card('Studio Mac');
  const { color, width } = await card.evaluate((el) => {
    const style = getComputedStyle(el);
    return { color: style.borderTopColor, width: style.borderTopWidth };
  });
  await expect(card).toHaveCSS('border-left-color', color);
  await expect(card).toHaveCSS('border-left-width', width);
});

test('the matrix lists each harness’s installed version on each bench', async () => {
  await Benches.openList();

  const matrix = Benches.matrix('Harness versions on each bench');
  const studio = matrix.locator('tr[data-bench="studio-mac"]');
  await expect(studio).toContainText('2.1.0');
  await expect(studio).toContainText('0.9.1');

  const linux = matrix.locator('tr[data-bench="linux-box"]');
  await expect(linux).toContainText('2.0.5');
  await expect(linux).toContainText('Not installed');

  await expect(matrix.locator('tr[data-bench="new-bench"]')).toContainText(
    'Not reported',
  );
});

test('each cell shows its installed version next to the latest, and Update only where the bench may be updated and the harness is behind', async () => {
  await Benches.openList();
  const label = 'Harness versions on each bench';

  const claude = Benches.cell({
    label,
    benchId: 'studio-mac',
    harness: 'claude-code',
  });
  await expect(claude).toContainText('2.1.0');
  await expect(claude).toContainText('Latest 2.2.0');
  await expect(claude.getByRole('button', { name: /^Update/u })).toBeVisible();

  const codex = Benches.cell({
    label,
    benchId: 'studio-mac',
    harness: 'codex',
  });
  await expect(codex).toContainText('Latest');
  await expect(codex.getByRole('button', { name: /^Update/u })).toHaveCount(0);

  const linux = Benches.cell({
    label,
    benchId: 'linux-box',
    harness: 'claude-code',
  });
  await expect(linux).toContainText('Latest 2.2.0');
  await expect(linux.getByRole('button', { name: /^Update/u })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Update/u })).toHaveCount(1);
});

test('an update asked for from the list shows pending, then done with the new version, without reloading', async () => {
  await Benches.openList();
  const claude = Benches.cell({
    label: 'Harness versions on each bench',
    benchId: 'studio-mac',
    harness: 'claude-code',
  });

  await claude.getByRole('button', { name: /^Update/u }).click();
  await expect(claude).toContainText('Update requested');
  await expect(claude.getByRole('button', { name: /^Update/u })).toHaveCount(0);

  await Benches.completeUpdates();
  await expect(claude).toContainText('Updated to 2.2.0');
  await expect(claude).toContainText('Latest');
  await expect(claude).not.toContainText('Latest 2.2.0');
  await expect(claude.locator('.version')).toHaveText('2.2.0');
  await expect(claude.getByRole('button', { name: /^Update/u })).toHaveCount(0);
});

test('a bench page updates a harness the same way, and says when the bench may not be updated', async () => {
  await Benches.openBench('studio-mac');
  const claude = Benches.cell({
    label: 'Harness versions on Studio Mac',
    benchId: 'studio-mac',
    harness: 'claude-code',
  });
  await claude.getByRole('button', { name: /^Update/u }).click();
  await expect(claude).toContainText('Update requested');

  await Benches.completeUpdates();
  await expect(claude).toContainText('Updated to 2.2.0');
  await expect(claude.locator('.version')).toHaveText('2.2.0');

  await Benches.openBench('linux-box');
  await expect(page.getByRole('button', { name: /^Update/u })).toHaveCount(0);
  await expect(
    page.getByText('wasn’t paired with permission to update'),
  ).toHaveCount(1);
});

test('a bench that reports shows on the list without reloading', async () => {
  await Benches.openList();
  const studio = Benches.card('Studio Mac');
  await expect(studio.getByRole('meter', { name: 'CPU' })).not.toHaveAttribute(
    'aria-valuenow',
    '91',
  );

  await Benches.report('busy');
  await expect(studio.getByRole('meter', { name: 'CPU' })).toHaveAttribute(
    'aria-valuenow',
    '91',
  );

  await expect(Benches.card('Linux box')).toContainText('Offline');
  await Benches.report('harness-upgrade');
  await expect(Benches.card('Linux box')).toContainText('Online');
  await expect(
    Benches.matrix('Harness versions on each bench').locator(
      'tr[data-bench="linux-box"]',
    ),
  ).toContainText('2.1.0');
});

test('a bench page has its system, charts, processes, versions and watch list', async () => {
  await Benches.openList();
  await Benches.card('Studio Mac')
    .getByRole('link', { name: 'Studio Mac' })
    .click();
  await expect(page).toHaveURL(/\/benches\/studio-mac$/u);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Studio Mac',
  );
  const system = page.getByRole('region', { name: 'System' });
  await expect(system).toContainText('studio-mac.local');
  await expect(system).toContainText('Apple M3 Max, 16 cores');
  await expect(system).toContainText('64 GB');

  for (const title of ['CPU', 'Memory', 'Disk', 'Network, per sample']) {
    const chart = page.getByRole('figure').filter({ hasText: title });
    await expect(chart.locator('path.line').first()).toHaveAttribute(
      'd',
      /^M/u,
    );
    await expect(chart.locator('[data-axis="time"] span')).toHaveCount(3);
  }

  const processes = page.getByRole('list', {
    name: 'Watched processes on Studio Mac',
  });
  await expect(processes).toContainText('claude');
  await expect(
    processes.getByRole('listitem').filter({ hasText: 'docker' }),
  ).toContainText('Not running');

  const versions = Benches.matrix('Harness versions on Studio Mac');
  await expect(versions).toContainText('2.1.0');
  await expect(versions.getByRole('row')).toHaveCount(2);

  await expect(
    page
      .getByRole('region', { name: 'Settings', exact: true })
      .getByLabel('Process name'),
  ).toBeVisible();
});

test('the charts follow the range, and a range past 48 hours still draws from rollups', async () => {
  await Benches.openBench('studio-mac');
  const cpu = page.getByRole('figure').filter({ hasText: 'CPU' });
  await expect(cpu.locator('path.line')).toHaveAttribute('d', /^M/u);
  const day = await cpu.locator('path.line').getAttribute('d');

  await page.getByRole('button', { name: '30 days' }).click();
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(cpu.locator('path.line')).toHaveAttribute('d', /^M/u);
  expect(await cpu.locator('path.line').getAttribute('d')).not.toBe(day);
});

test('a bench page follows its bench live', async () => {
  await Benches.openBench('studio-mac');
  const cpu = page.getByRole('meter', { name: 'CPU' });
  await expect(cpu).not.toHaveAttribute('aria-valuenow', '91');

  await Benches.report('busy');
  await expect(cpu).toHaveAttribute('aria-valuenow', '91');
});

test('a bench that has never reported says so on its page', async () => {
  await Benches.openBench('new-bench');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New bench');
  await expect(page.getByText('Never reported', { exact: true })).toBeVisible();
  await expect(page.getByText('hasn’t reported what it is yet')).toBeVisible();
  await expect(page.getByText('No samples in this range.')).toHaveCount(4);
});

test('a bench that is not the person’s is not found', async () => {
  const response = await page.goto('/benches/not-mine');
  expect(response?.status()).toBe(404);
});

test('at 390 px the list and a bench page reflow without sideways scroll', async () => {
  await page.setViewportSize({ width: 390, height: 844 });

  await Benches.openList();
  expect(await Benches.overflow()).toBeLessThanOrEqual(0);
  const matrix = Benches.matrix('Harness versions on each bench');
  await Benches.expectTapTargets([
    Benches.card('Studio Mac').getByRole('link', { name: 'Studio Mac' }),
    matrix.getByRole('link', { name: 'Studio Mac' }),
  ]);
  await expect(matrix.locator('tr[data-bench="studio-mac"]')).toContainText(
    'codex',
  );
  await Benches.expectTapTargets([
    matrix.getByRole('button', { name: /^Update/u }).first(),
  ]);

  await Benches.openBench('studio-mac');
  await expect(page.locator('path.line').first()).toHaveAttribute('d', /^M/u);
  expect(await Benches.overflow()).toBeLessThanOrEqual(0);
  await Benches.expectTapTargets([
    page.getByRole('link', { name: 'All benches' }),
    page.getByRole('button', { name: '1 hour' }),
    page.getByRole('button', { name: '90 days' }),
    page.getByRole('button', { name: /^Update/u }).first(),
  ]);

  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.locator('path.line').first()).toHaveAttribute('d', /^M/u);
  expect(await Benches.overflow()).toBeLessThanOrEqual(0);
});
