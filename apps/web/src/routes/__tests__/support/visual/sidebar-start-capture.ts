import { expect } from '@playwright/test';
import { SidebarChoiceSetup } from '#support/shell/sidebar-choice-setup.ts';
import { StubSwitches } from '#support/shell/stub-switches.ts';
import { SweptPages } from '#support/shell/swept-pages.ts';
import { SweptStubs } from '#support/shell/swept-stubs.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

/** The pages the sidebar narrows most, filled, at the width where it first appears. */
export class SidebarStartCapture {
  static async capture(
    props: CaptureProps & { theme: string; mode: string },
  ): Promise<void> {
    const { page, missionControl, testInfo, theme, mode } = props;
    await page.setViewportSize({ width: 1168, height: 800 });
    await SidebarChoiceSetup.expanded(page);
    await SweptStubs.fill({ page, missionControl });
    await StubSwitches.post({
      page,
      missionControl,
      path: '/api/auth/appearance/update',
      options: { data: { theme, mode } },
    });

    for (const swept of [
      SweptPages.HOME,
      SweptPages.AGENTS,
      SweptPages.OBJECTIVE,
      SweptPages.GITHUB_REVIEW,
      SweptPages.WATCHED_CHECKS,
    ]) {
      await SweptPages.open({ page, missionControl, swept });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      await ScreenShot.attach({
        page,
        name: `${swept.name}-1168-${props.name}.png`,
        testInfo,
      });
    }
  }
}
