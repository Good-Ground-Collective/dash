import { expect, type Page, type TestInfo } from '@playwright/test';
import { ScreenShot } from './screen-shot.ts';

const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 720 };

interface CaptureProps {
  page: Page;
  missionControl: string;
  name: string;
  testInfo: TestInfo;
}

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

/** The review queue with a row selected on a desktop, and on a phone. */
export class ReviewQueueCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `github-queue-${view}-${props.name}.png`,
        testInfo,
      });

    await page.request.post(
      `${props.missionControl}/integrations/github/__stub/feed?name=populated`,
    );
    await page.goto('/github?tab=review');
    await expect(async () => {
      await page.keyboard.press('j');
      await expect(page.locator('[aria-current="true"]')).toHaveCount(1, {
        timeout: 500,
      });
    }).toPass();
    await page.keyboard.press('j');
    await shoot('selected');

    await page.setViewportSize(phone);
    await page.goto('/github?tab=review');
    await shoot('390');
    await page.setViewportSize(desktop);
  }
}
