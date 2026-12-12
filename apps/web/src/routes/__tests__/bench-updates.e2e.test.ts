import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** One harness cell of the Benches pages' version matrices. */
class Cell {
  static of(props: { label: string; harness: string }): Locator {
    return page
      .getByRole('table', { name: props.label })
      .locator(`tr[data-bench="studio-mac"] td[data-label="${props.harness}"]`);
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

test('an update Mission Control refuses is said in its own cell on the list and on the bench page, and in no other', async () => {
  const refusal = 'Mission Control didn’t take that';
  await page.request.post(`${missionControl}/api/benches/__stub/refuse`);

  await page.goto('/benches');
  await briefing.listening();
  const listCell = Cell.of({
    label: 'Harness versions on each bench',
    harness: 'claude-code',
  });
  await listCell.getByRole('button', { name: /^Update/u }).click();
  await expect(listCell.getByRole('alert')).toContainText(refusal);
  await expect(page.getByRole('alert')).toHaveCount(1);

  await page.goto('/benches/studio-mac');
  await briefing.listening();
  const benchCell = Cell.of({
    label: 'Harness versions on Studio Mac',
    harness: 'claude-code',
  });
  await benchCell.getByRole('button', { name: /^Update/u }).click();
  await expect(benchCell.getByRole('alert')).toContainText(refusal);
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(
    Cell.of({
      label: 'Harness versions on Studio Mac',
      harness: 'codex',
    }).getByRole('alert'),
  ).toHaveCount(0);
});

/** The bench page's daemon and plugin versions and the buttons that update them. */
class Tooling {
  static section(): Locator {
    return page.getByRole('region', { name: 'Daemon and plugins' });
  }

  static tool(id: string): Locator {
    return Tooling.section().locator(`li[data-tool="${id}"]`);
  }

  static async open(benchId: string): Promise<void> {
    await page.goto(`/benches/${benchId}`);
    await briefing.listening();
  }

  static async confirm(props: {
    action: 'bench-daemon' | 'claude-plugins';
    button: string;
    dialog: string;
    confirm: string;
  }): Promise<Locator> {
    await Tooling.section().getByRole('button', { name: props.button }).click();
    const dialog = page.getByRole('alertdialog', { name: props.dialog });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: props.confirm }).click();
    return Tooling.section().locator(`[data-action="${props.action}"]`);
  }
}

test('the bench page shows each tool installed and latest, marks the ones behind, and shows dash-hooks for information', async () => {
  await Tooling.open('studio-mac');

  const daemon = Tooling.tool('bench-daemon');
  await expect(daemon).toContainText('Installed 0.3.0');
  await expect(daemon).toContainText('Latest 0.4.0');
  await expect(daemon).toContainText('Behind');
  await expect(Tooling.tool('flight-rules@flight-rules')).toContainText(
    'Behind',
  );
  const heartbeats = Tooling.tool('dash-heartbeats@dash');
  await expect(heartbeats).toContainText('Installed 1.0.0');
  await expect(heartbeats.locator('span[data-mark="current"]')).toHaveText(
    'Latest',
  );
  await expect(heartbeats).not.toContainText('Behind');
  const hooks = Tooling.tool('dash-hooks');
  await expect(hooks).toContainText('Installed 1.2.0');
  await expect(hooks).toContainText('For information');
  await expect(hooks).not.toContainText('Behind');
});

test('the benches list marks a bench whose daemon or plugins are behind, and no other', async () => {
  await page.goto('/benches');
  await briefing.listening();

  const studio = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'Studio Mac', exact: true }),
  });
  const linux = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'Linux box', exact: true }),
  });
  await expect(studio).toContainText('Behind');
  await expect(linux).not.toContainText('Behind');
});

test('updating the daemon asks first, says it will restart, then shows progress and the outcome', async () => {
  await Tooling.open('studio-mac');
  const button = Tooling.section().getByRole('button', {
    name: 'Update the bench daemon now',
  });

  await button.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('will restart');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(Tooling.section().getByRole('status')).toHaveCount(0);

  const action = await Tooling.confirm({
    action: 'bench-daemon',
    button: 'Update the bench daemon now',
    dialog: 'Update the bench daemon on Studio Mac?',
    confirm: 'Update and restart',
  });
  await expect(action).toContainText('Update requested');
  await expect(button).toBeDisabled();

  await page.request.post(
    `${missionControl}/api/benches/__stub/complete-update`,
  );
  await expect(action).toContainText('Updated', { timeout: 20_000 });
  await expect(Tooling.tool('bench-daemon')).toContainText('Installed 0.4.0');
  await expect(Tooling.tool('bench-daemon')).not.toContainText('Behind');
  await expect(button).toBeEnabled();
});

test('a failed plugin update shows the failing step’s output', async () => {
  await Tooling.open('studio-mac');

  const action = await Tooling.confirm({
    action: 'claude-plugins',
    button: 'Update Claude Code plugins',
    dialog: 'Update the Claude Code plugins on Studio Mac?',
    confirm: 'Update plugins',
  });
  await expect(action).toContainText('Update requested');

  await page.request.post(`${missionControl}/api/benches/__stub/fail-update`);
  await expect(action).toContainText('Update failed', { timeout: 20_000 });
  await expect(action).toContainText(
    'claude plugin update flight-rules@flight-rules: exit status 1',
  );
});

test('a refused daemon update says so in the daemon’s row and nowhere else', async () => {
  await page.request.post(`${missionControl}/api/benches/__stub/refuse`);
  await Tooling.open('studio-mac');

  const action = await Tooling.confirm({
    action: 'bench-daemon',
    button: 'Update the bench daemon now',
    dialog: 'Update the bench daemon on Studio Mac?',
    confirm: 'Update and restart',
  });

  await expect(action.getByRole('alert')).toContainText(
    'Mission Control didn’t take that',
  );
  await expect(
    Tooling.section()
      .locator('[data-action="claude-plugins"]')
      .getByRole('alert'),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('table', { name: 'Harness versions on Studio Mac' })
      .getByRole('alert'),
  ).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(1);
});

test('a bench that was not paired to update has the notice in place of the buttons', async () => {
  await Tooling.open('linux-box');

  await expect(Tooling.tool('bench-daemon')).toContainText('Installed 0.4.0');
  await expect(
    Tooling.section().getByRole('button', { name: /^Update/u }),
  ).toHaveCount(0);
  await expect(
    page.getByText('wasn’t paired with permission to update'),
  ).toHaveCount(1);
});

test('a bench whose update matrix Mission Control did not send explains it instead of showing disabled buttons', async () => {
  await page.request.post(
    `${missionControl}/api/benches/__stub/withhold-updates`,
  );
  await Tooling.open('studio-mac');

  await expect(Tooling.tool('bench-daemon')).toContainText('Installed 0.3.0');
  await expect(
    Tooling.section().getByText(
      'didn’t send whether Studio Mac can be updated',
    ),
  ).toBeVisible();
  await expect(
    Tooling.section().getByRole('button', { name: /^Update/u }),
  ).toHaveCount(0);
});
