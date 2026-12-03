import { expect, type Page } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

/** The review queue with a row selected on a desktop and on a phone, then the snooze picker in both, the Snoozed section and the Dependency updates section open. */
export class ReviewQueueCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `github-queue-${view}-${props.name}.png`,
        testInfo,
      });

    await page.request.post(
      `${props.missionControl}/integrations/github/__stub/feed?name=populated`,
    );
    await page.goto('/github?tab=review');
    await page.locator('.queue[data-ready]').waitFor();
    await page.keyboard.press('j');
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1);
    await shoot('selected');

    await page.keyboard.press('s');
    await expect(page.getByRole('dialog', { name: /Snooze/u })).toBeVisible();
    await shoot('snooze-picker');
    await page.keyboard.press('Escape');

    await page.setViewportSize(phone);
    await page.goto('/github?tab=review');
    await shoot('390');
    await page
      .getByRole('button', { name: /^Snooze / })
      .first()
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shoot('snooze-sheet-390');
    await page.getByRole('button', { name: /^2 hours/ }).click();
    await ReviewQueueCapture.showSnoozed({ page, shoot });
    await page.setViewportSize(desktop);
    await ReviewQueueCapture.showSnoozed({ page, shoot });

    await page.request.post(
      `${props.missionControl}/integrations/github/__stub/feed?name=dependency-updates`,
    );
    await ReviewQueueCapture.showDependencyUpdates({ page, shoot });
    await page.setViewportSize(phone);
    await ReviewQueueCapture.showDependencyUpdates({ page, shoot });
  }

  private static async showDependencyUpdates(props: {
    page: Page;
    shoot: (view: string) => Promise<void>;
  }): Promise<void> {
    const { page } = props;
    await page.goto('/github?tab=review');
    await page.locator('.queue[data-ready]').waitFor();
    await page.locator('details.updates summary').click();
    await expect(page.locator('details.updates')).toHaveAttribute('open');
    await page.locator('details.updates').scrollIntoViewIfNeeded();
    await props.shoot(
      `dependency-updates-${String(page.viewportSize()?.width)}`,
    );
  }

  private static async showSnoozed(props: {
    page: Page;
    shoot: (view: string) => Promise<void>;
  }): Promise<void> {
    const { page } = props;
    await page.reload();
    await page.locator('.queue[data-ready]').waitFor();
    await page.locator('details.snoozed summary').click();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await props.shoot(`snoozed-${String(page.viewportSize()?.width)}`);
  }
}
