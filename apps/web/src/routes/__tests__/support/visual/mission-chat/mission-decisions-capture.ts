import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { MissionDecisionsDriver } from '#support/objectives/mission/mission-decisions-driver.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/**
 * The Mission tab's Decisions panel with decisions waiting and with none, on a desktop and a
 * phone, where a chip leads the tab.
 */
export class MissionDecisionsCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl, testInfo, name } = props;
    const driver = new MissionDecisionsDriver({ page, missionControl });
    const attach = async (shot: string) =>
      ScreenShot.attachWindow({
        page,
        name: `${shot}-${name}.png`,
        testInfo,
      });

    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await driver.show({ subagent: true });
      await expect(driver.rows()).toHaveCount(3);
      if (size === phone) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(driver.chip()).toBeInViewport();
        await attach(`mission-decisions-chip-${view}`);
      }
      await driver.panel().evaluate((panel) => panel.scrollIntoView());
      expect(await driver.uncovered(driver.heading())).toBe(true);
      await attach(`mission-decisions-${view}`);

      await driver.showNone();
      await expect(driver.count()).toHaveText('0');
      await driver.panel().evaluate((panel) => panel.scrollIntoView());
      expect(await driver.uncovered(driver.heading())).toBe(true);
      await attach(`mission-decisions-none-${view}`);
    }

    await page.request.post(
      `${missionControl}/objectives/__stub/mission-chat?state=none`,
    );
    await page.request.post(
      `${missionControl}/objectives/__stub/mission?name=none`,
    );
    await driver.post('needs-you/__stub/scenario?name=empty');
    await page.setViewportSize(desktop);
  }
}
