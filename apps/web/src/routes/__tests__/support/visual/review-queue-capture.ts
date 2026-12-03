import { expect } from '@playwright/test';
import { phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

const desktop = { width: 1280, height: 720 };

/** The review queue with a row selected on a desktop, and on a phone. */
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

    await page.setViewportSize(phone);
    await page.goto('/github?tab=review');
    await shoot('390');
    await page.setViewportSize(desktop);
  }
}
