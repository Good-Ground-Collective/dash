import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

/** An initiative's detail page with its agents' artifacts and a question waiting on you and a work group expanded, and the same on a phone. */
export class ObjectiveDetailCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `objective-detail-${view}-${props.name}.png`,
        testInfo,
      });
    const heading = page.getByRole('heading', {
      level: 1,
      name: 'Public launch',
    });

    await page.request.post(
      `${props.missionControl}/objectives/__stub/scenario?name=populated`,
    );
    await page.request.post(
      `${props.missionControl}/objectives/__stub/activity?name=published`,
    );
    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await page.goto('/objectives/PVT_launch');
      await expect(heading).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(view);

      await page
        .getByRole('button', { name: /^Show \d+ more$/u })
        .first()
        .click();
      await shoot(`${view}-expanded`);
    }
    await page.request.post(
      `${props.missionControl}/objectives/__stub/activity?name=none`,
    );
    await page.setViewportSize(desktop);
  }
}
