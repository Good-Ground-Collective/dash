import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/** Settings → Benches with the Personal switch refused on a bench others have unfinished work on, on a desktop and at phone width. */
export class BenchRefusalCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl, name, testInfo } = props;
    await page.request.post(
      `${missionControl}/api/benches/__stub/others-working`,
    );

    for (const [width, viewport] of [
      ['desktop', desktop],
      ['390', phone],
    ] as const) {
      await page.setViewportSize(viewport);
      await page.goto('/settings/benches');
      await page.waitForLoadState('networkidle');
      const bench = page.getByRole('region', {
        name: 'Studio Mac',
        exact: true,
      });
      await bench
        .getByRole('switch', { name: 'Personal bench Studio Mac' })
        .click();
      await expect(bench.getByRole('alert')).toBeVisible();
      await ScreenShot.attachPart({
        part: bench,
        name: `settings-benches-refused-${width}-${name}.png`,
        testInfo,
      });
    }
    await page.setViewportSize(desktop);
  }
}
