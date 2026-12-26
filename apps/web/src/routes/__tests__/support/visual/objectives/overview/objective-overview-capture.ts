import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { OverviewPageDriver } from '#support/objectives/overview/overview-page-driver.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/**
 * An initiative's Overview with a mission running, a question waiting, tickets needing attention,
 * a row open and a read cut short, then an epic's Overview, each on desktop and a phone.
 */
export class ObjectiveOverviewCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
    const view = new OverviewPageDriver({ page, missionControl });
    const post = async (path: string) =>
      page.request.post(`${missionControl}/objectives/__stub/${path}`);
    const shoot = async (part: string) =>
      ScreenShot.attach({
        page,
        name: `objective-overview-${part}-${props.name}.png`,
        testInfo,
      });

    await post('scenario?name=overview-truncated');
    await post('activity?name=published');
    await post('mission?name=initiative');
    await post('attention?name=listed');
    for (const [size, width] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await page.goto('/objectives/PVT_launch');
      await expect(
        page.getByRole('region', { name: 'Waiting on you' }),
      ).toBeVisible();
      await expect(view.attention()).toBeVisible();
      await expect(view.notices()).toBeVisible();
      await shoot(width);

      await page.locator('details[data-epic="E_passkeys"] summary').click();
      await shoot(`${width}-row-open`);

      await page.goto('/objectives/E_passkeys');
      await expect(page.getByRole('region', { name: 'Tickets' })).toBeVisible();
      await shoot(`${width}-epic`);
    }
    await post('mission?name=none');
    await post('attention?name=none');
    await post('activity?name=none');
    await post('scenario?name=populated');
    await page.setViewportSize(desktop);
  }
}
