import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import type { WorkspaceSettingOverrides } from '#lib/api/workspaces/workspace-settings-contracts.ts';
import { phone, TapTargets } from '#support/layout/tap-targets.ts';
import { WorkspaceSettingsPages } from '#support/workspaces/workspace-settings-pages.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const budgets = '/settings/workspace/budgets';
const mention = 'Mention monthly budget (USD)';
const summary = 'Session summary monthly budget (USD)';

let missionControl = '';
let pages: WorkspaceSettingsPages;

class BudgetsPage {
  static hour(page: Page, name: string) {
    return page
      .getByRole('group', { name: 'Briefing hours' })
      .getByRole('button', { name });
  }

  static async save(page: Page): Promise<void> {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').getByText('Saved')).toBeVisible();
  }

  static async saveElsewhere(
    page: Page,
    overrides: Partial<WorkspaceSettingOverrides>,
  ): Promise<void> {
    await page.request.post(
      `${missionControl}/api/workspaces/__stub/settings`,
      { data: overrides },
    );
  }
}

test.beforeEach(async ({ page }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  pages = new WorkspaceSettingsPages({ page, missionControl });
  await pages.signIn('one-workspace');
});

test('an owner saves values and clears them back to the defaults', async ({
  page,
}) => {
  await pages.open(budgets);
  await expect(page.getByLabel(mention)).toHaveValue('');
  await expect(page.getByLabel(mention)).toHaveAttribute('placeholder', '5');
  await expect(page.getByLabel('Time zone')).toHaveAttribute(
    'placeholder',
    'America/New_York',
  );
  await expect(BudgetsPage.hour(page, '07:00, default')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  const model = page.getByLabel('Briefing model');
  await expect(model).toHaveValue('');
  await expect(model.getByRole('option')).toHaveText([
    'gpt-6-luna',
    'gpt-6-sol',
  ]);

  await page.getByLabel(mention).fill('7.5');
  await model.selectOption('gpt-6-sol');
  await page.getByLabel('Time zone').fill('Europe/London');
  await BudgetsPage.hour(page, '08:00').click();
  await BudgetsPage.save(page);
  await page.reload();
  await page.waitForLoadState('networkidle');

  await expect(page.getByLabel(mention)).toHaveValue('7.5');
  await expect(model).toHaveValue('gpt-6-sol');
  await expect(page.getByLabel('Time zone')).toHaveValue('Europe/London');
  await expect(BudgetsPage.hour(page, '08:00')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByLabel(mention).fill('');
  await model.selectOption('');
  await page.getByLabel('Time zone').fill('');
  await BudgetsPage.hour(page, '08:00').click();
  await BudgetsPage.save(page);
  await page.reload();
  await page.waitForLoadState('networkidle');

  await expect(page.getByLabel(mention)).toHaveValue('');
  await expect(model).toHaveValue('');
  await expect(page.getByLabel('Time zone')).toHaveValue('');
  await expect(BudgetsPage.hour(page, '07:00, default')).toBeVisible();
});

test('a refused save and a value that can’t be sent are each shown as an alert', async ({
  page,
}) => {
  await pages.open(budgets);

  await page.getByLabel('Time zone').fill('Nowhere/Special');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Not an IANA time zone name',
  );

  await page.getByLabel('Time zone').fill('');
  await pages.choose('member');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('alert')).toHaveText(
    'Your role in this workspace doesn’t allow that.',
  );
});

test('the page reads the settings again when someone else saves them, keeping what was typed', async ({
  page,
}) => {
  await pages.open(budgets);
  await page.getByLabel(summary).fill('3');

  await BudgetsPage.saveElsewhere(page, {
    mentionMonthlyBudgetUsd: 9,
    summaryMonthlyBudgetUsd: 8,
  });

  await expect(page.getByLabel(mention)).toHaveValue('9');
  await expect(page.getByLabel(summary)).toHaveValue('3');
});

test('a member sees the values and can change none of them', async ({
  page,
}) => {
  await BudgetsPage.saveElsewhere(page, {
    mentionMonthlyBudgetUsd: 9,
    briefingHours: [8],
  });
  await pages.choose('member');
  await pages.open(budgets);

  await expect(page.getByLabel(mention)).toHaveValue('9');
  await expect(BudgetsPage.hour(page, '08:00')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const form = page.locator('[data-part="workspace-budgets"]');
  for (const control of await form.locator('input, select, button').all()) {
    await expect(control).toBeDisabled();
  }
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
});

test('on a phone every control is tall enough to tap', async ({ page }) => {
  await page.setViewportSize(phone);
  await pages.open(budgets);

  await TapTargets.expectTallEnough(page.getByLabel(mention));
  await TapTargets.expectTallEnough(page.getByLabel('Briefing model'));
  await TapTargets.expectTallEnough(BudgetsPage.hour(page, '00:00'));
  await TapTargets.expectTallEnough(page.getByRole('button', { name: 'Save' }));
});
