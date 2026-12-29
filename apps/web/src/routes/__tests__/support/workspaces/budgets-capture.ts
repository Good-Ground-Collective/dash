import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

const sizes = [
  { width: 'desktop', size: desktop },
  { width: '390', size: phone },
] as const;

/** The Budgets page as an owner and as a member see it, at desktop width and on a phone. */
export class BudgetsCapture {
  static async capture(
    props: CaptureProps & { theme: string; mode: string },
  ): Promise<void> {
    const { page, missionControl, theme, mode } = props;
    for (const path of [
      '/api/auth/__stub/reset',
      '/api/auth/__stub/sign-in',
      '/api/workspaces/__stub/scenario?name=one-workspace',
    ]) {
      await page.request.post(`${missionControl}${path}`);
    }
    await page.request.post(`${missionControl}/api/auth/appearance/update`, {
      data: { theme, mode },
    });
    await page.request.post(
      `${missionControl}/api/workspaces/__stub/settings`,
      { data: { mentionMonthlyBudgetUsd: 7.5, briefingHours: [8, 13] } },
    );

    for (const view of ['owner', 'member']) {
      if (view === 'member') {
        await page.request.post(
          `${missionControl}/api/workspaces/__stub/settings`,
          { data: { briefingModel: 'gpt-6-sol' } },
        );
        await page.request.post(
          `${missionControl}/api/workspaces/__stub/scenario?name=member`,
        );
      }
      for (const { width, size } of sizes) {
        await page.setViewportSize(size);
        await page.goto('/settings/workspace/budgets');
        await expect(
          page.getByLabel('Mention monthly budget (USD)'),
        ).toHaveValue('7.5');
        await expect(page.getByLabel('Briefing model')).toHaveValue(
          view === 'owner' ? '' : 'gpt-6-sol',
        );
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
        await ScreenShot.attach({
          page,
          name: `workspace-budgets-${view}-${width}-${theme}-${mode}.png`,
          testInfo: props.testInfo,
        });
      }
    }
    await page.setViewportSize(desktop);
  }
}
