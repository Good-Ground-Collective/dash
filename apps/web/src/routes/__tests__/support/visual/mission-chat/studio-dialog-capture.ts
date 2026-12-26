import { expect } from '@playwright/test';
import { phone } from '#support/layout/tap-targets.ts';
import { MissionDialogDriver } from '#support/objectives/mission/mission-dialog-driver.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/**
 * The mockup question opened from the mission chat: the dialog on a desktop, and the sheet that
 * stands in for it on a phone.
 */
export class StudioDialogCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl, testInfo, name } = props;
    const driver = new MissionDialogDriver({ page, missionControl });

    await driver.show();
    await driver.open();
    await driver.studio.expectFrames();
    await expect(driver.studio.rail()).toContainText('Comments · 2');
    await ScreenShot.attachWindow({
      page,
      name: `studio-dialog-desktop-${name}.png`,
      testInfo,
    });

    await driver.show();
    await page.setViewportSize(phone);
    await driver.opener().click();
    await expect(driver.studio.phoneSheet()).toBeVisible();
    await expect(
      page.frameLocator('iframe').getByRole('heading'),
    ).toBeVisible();
    await ScreenShot.attachWindow({
      page,
      name: `studio-dialog-390-${name}.png`,
      testInfo,
    });

    await page.request.post(
      `${missionControl}/objectives/__stub/mission-chat?state=none`,
    );
    await driver.studio.post('needs-you/__stub/scenario?name=empty');
  }
}
