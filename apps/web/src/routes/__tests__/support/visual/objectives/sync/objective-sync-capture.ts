import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/**
 * The header's Sync now while idle, syncing, just synced, paused, cooling down and after a failed
 * read, beside a running mission's controls, each on desktop and a phone.
 */
export class ObjectiveSyncCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
    const post = async (path: string) =>
      page.request.post(`${missionControl}/objectives/__stub/${path}`);
    const region = page.locator('[data-part="objective-sync"]');
    const button = region.getByRole('button', { name: /^Sync/u });
    const shoot = async (state: string) =>
      ScreenShot.attach({
        page,
        name: `objective-sync-${state}-${props.name}.png`,
        testInfo,
      });
    const open = async () => {
      const listening = page.waitForResponse(/\/events$/u);
      await page.goto('/objectives/E_passkeys');
      await listening;
    };
    const press = async () => {
      await open();
      await button.click();
      await expect(button).toHaveText('Syncing…');
    };

    await post('scenario?name=populated');
    await post('mission?name=running');
    await post('mission-chat?state=running');
    for (const [size, width] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await open();
      await expect(button).toBeEnabled();
      await shoot(`idle-${width}`);

      await press();
      await shoot(`syncing-${width}`);
      await post('sync-finished?status=synced');
      await expect(region).toContainText('Synced just now');
      await shoot(`synced-${width}`);

      await press();
      await post(
        `sync-finished?${new URLSearchParams({ status: 'skipped', message: 'GitHub’s rate limit for this connection is used up; Dash reads again after 14:05 UTC.' }).toString()}`,
      );
      await expect(region.getByRole('alert')).toBeVisible();
      await shoot(`paused-${width}`);

      await post('sync-answer?name=cooldown');
      await open();
      await button.click();
      await expect(region.getByRole('alert')).toContainText('Try again in');
      await shoot(`cooldown-${width}`);
      await post('sync-answer?name=accepted');

      await post('scenario?name=sync-error');
      await open();
      await expect(region.getByRole('alert')).toBeVisible();
      await shoot(`failed-${width}`);
      await post('scenario?name=populated');
    }
    await post('mission-chat?state=none');
    await post('mission?name=none');
    await page.setViewportSize(desktop);
  }
}
