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
  await page.request.post(`${missionControl}/api/benches/__stub/refuse`);
});

test('an update Mission Control refuses is said in its own cell on the list and on the bench page, and in no other', async () => {
  const refusal = 'Mission Control didn’t take that';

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
