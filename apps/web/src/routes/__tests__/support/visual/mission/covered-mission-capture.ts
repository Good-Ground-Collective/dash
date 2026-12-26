import { type APIResponse, expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/**
 * The Mission tab of an epic covered by its initiative's mission, with its Stop asking to be
 * confirmed, and of a Jira epic standing alone, each on desktop and a phone.
 */
export class CoveredMissionCapture {
  static async capture(props: {
    page: CaptureProps['page'];
    testInfo: CaptureProps['testInfo'];
    name: string;
    post: (path: string) => Promise<APIResponse>;
  }): Promise<void> {
    const { page, testInfo, post } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `objective-mission-${view}-${props.name}.png`,
        testInfo,
      });
    const panel = page.getByRole('region', { name: 'Mission', exact: true });

    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await post('/objectives/__stub/mission?name=initiative-planned');
      await page.goto('/objectives/E_passkeys?tab=mission');
      await expect(
        panel.getByRole('link', { name: 'Public launch' }),
      ).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`covered-${view}`);

      await panel.locator('summary', { hasText: 'Stop mission' }).click();
      await expect(panel).toContainText('whole initiative Public launch');
      await shoot(`covered-stop-confirm-${view}`);

      await post('/objectives/__stub/mission-chat?state=running&on=PVT_launch');
      await page.goto('/objectives/E_passkeys?tab=mission');
      const controls = page.locator('[data-part="objective-actions"]');
      await controls.locator('summary', { hasText: 'Stop' }).click();
      await expect(controls).toContainText('whole initiative Public launch');
      await shoot(`covered-header-stop-confirm-${view}`);
      await post('/objectives/__stub/mission-chat?state=none');

      await post('/objectives/__stub/scenario?name=with-jira');
      await post('/objectives/__stub/mission?name=standalone');
      await page.goto('/objectives/10012?tab=mission');
      await expect(page.getByRole('list', { name: 'Waves' })).toContainText(
        'DL-24',
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(`standalone-${view}`);
      await post('/objectives/__stub/scenario?name=populated');
    }
    await post('/objectives/__stub/mission?name=none');
  }
}
