import { expect } from '@playwright/test';
import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

/** Every tab of an initiative's detail page with its engineer, its agents' artifacts, a question waiting on you, a work group expanded and its description expanded, on desktop and a phone; then a Jira epic whose engineer came from its idea. */
export class ObjectiveDetailCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `objective-detail-${view}-${props.name}.png`,
        testInfo,
      });
    const post = async (path: string) =>
      page.request.post(`${missionControl}/objectives/__stub/${path}`);

    await post('scenario?name=populated');
    await post('activity?name=published');
    await post('mission?name=initiative');
    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await ObjectiveDetailCapture.captureTabs({ page, view, shoot });
    }
    await post('mission?name=none');
    await ObjectiveDetailCapture.captureInheritedEngineer({
      ...props,
      shoot,
    });
    await post('activity?name=none');
    await page.setViewportSize(desktop);
  }

  private static async captureTabs(props: {
    page: CaptureProps['page'];
    view: string;
    shoot: (view: string) => Promise<void>;
  }): Promise<void> {
    const { page, view, shoot } = props;
    const open = async (tab: string) => {
      await page.goto(`/objectives/PVT_launch?tab=${tab}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Public launch' }),
      ).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
    };

    for (const tab of ObjectiveTabs.KEYS) {
      await open(tab);
      await shoot(`${view}-${tab}`);
    }

    await open('work');
    await page
      .getByRole('button', { name: /^Show \d+ more$/u })
      .first()
      .click();
    await shoot(`${view}-work-expanded`);

    await open('overview');
    await page
      .locator('[data-part="objective-description"]')
      .getByRole('button', { name: 'Show more' })
      .click();
    await shoot(`${view}-description-expanded`);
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
