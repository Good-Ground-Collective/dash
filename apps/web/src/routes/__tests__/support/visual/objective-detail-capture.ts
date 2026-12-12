import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

/** An initiative's detail page with its engineer, its description expanded, its agents' artifacts, a question waiting on you and a work group expanded, and the same on a phone; then a Jira epic whose engineer came from its idea. */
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

      await page
        .locator('[data-part="objective-description"]')
        .getByRole('button', { name: 'Show more' })
        .click();
      await shoot(`${view}-description-expanded`);
    }
    await ObjectiveDetailCapture.captureInheritedEngineer({
      ...props,
      shoot,
    });
    await page.request.post(
      `${props.missionControl}/objectives/__stub/activity?name=none`,
    );
    await page.setViewportSize(desktop);
  }

  private static async captureInheritedEngineer(
    props: CaptureProps & { shoot: (view: string) => Promise<void> },
  ): Promise<void> {
    const { page } = props;
    await page.request.post(
      `${props.missionControl}/objectives/__stub/scenario?name=with-jira`,
    );
    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await page.goto('/objectives/10011');
      await expect(
        page.locator('[data-part="objective-engineer"]'),
      ).toContainText('from the idea');
      await page.evaluate(() => window.scrollTo(0, 0));
      await props.shoot(`${view}-inherited-engineer`);
    }
    await page.request.post(
      `${props.missionControl}/objectives/__stub/scenario?name=populated`,
    );
    await page.setViewportSize(desktop);
  }
}
