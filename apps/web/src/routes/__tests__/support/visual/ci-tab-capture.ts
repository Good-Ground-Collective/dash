import { expect } from '@playwright/test';
import { phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

const desktop = { width: 1280, height: 720 };

/** The CI tab with every square state, a tile's slide-out, and both on a phone. */
export class CiTabCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `github-ci-${view}-${props.name}.png`,
        testInfo,
      });
    const sheet = page.getByRole('dialog');

    await page.request.post(
      `${props.missionControl}/integrations/github/__stub/feed?name=ci-states`,
    );
    await page.goto('/github?tab=ci');
    await shoot('dashboard');
    await page
      .getByRole('button', { name: 'acme-labs/web: Deploy to Staging failing' })
      .click();
    await expect(sheet).toBeVisible();
    await shoot('slide-out');
    await page.keyboard.press('Escape');

    await page.setViewportSize(phone);
    await page.goto('/github?tab=ci');
    await shoot('dashboard-390');
    await page.getByRole('button', { name: /^Not watched, failing/u }).click();
    await expect(sheet).toBeVisible();
    await shoot('slide-out-390');
    await page.keyboard.press('Escape');
    await page.setViewportSize(desktop);
  }
}
