import { expect, type Page } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

const reviewRequest = encodeURIComponent('acme-labs/api/pull/405');
const myPullRequest = encodeURIComponent('acme-labs/web/pull/90');

/** The PR view with the review bar enabled and disabled, each action's dialog, a refusal and a posted review, on a desktop and on a phone. */
export class PullReviewCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `pull-review-${view}-${props.name}.png`,
        testInfo,
      });
    const stub = async (path: string) =>
      page.request.post(
        `${props.missionControl}/integrations/github/__stub/${path}`,
      );

    await stub('feed?name=populated');
    await stub('pull-details?name=normal');
    await page.request.post(
      `${props.missionControl}/integrations/github/pulls/__stub/reviews`,
      {
        data: { scenario: 'allowed' },
      },
    );

    for (const [size, width] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await page.goto(`/github/pulls/${myPullRequest}`);
      await expect(page.getByRole('group', { name: 'Review' })).toBeVisible();
      await shoot(`disabled-${width}`);

      await page.goto(`/github/pulls/${reviewRequest}`);
      await expect(page.getByRole('group', { name: 'Review' })).toBeVisible();
      await shoot(`enabled-${width}`);

      await PullReviewCapture.dialogs({ page, shoot, width });
    }
    await page.setViewportSize(desktop);
  }

  private static async dialogs(props: {
    page: Page;
    shoot: (view: string) => Promise<void>;
    width: string;
  }): Promise<void> {
    const { page, shoot, width } = props;
    const bar = page.getByRole('group', { name: 'Review' });
    const dialog = page.getByRole('dialog');

    for (const [name, slug] of [
      ['Approve', 'approve'],
      ['Request changes', 'request-changes'],
      ['Comment', 'comment'],
    ] as const) {
      await bar.getByRole('button', { name }).click();
      await expect(dialog).toBeVisible();
      await shoot(`dialog-${slug}-${width}`);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
    }

    await bar.getByRole('button', { name: 'Comment' }).click();
    await dialog.getByLabel('Review comment').fill('Please throttle this.');
    await dialog.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await shoot(`error-${width}`);
    await dialog.getByLabel('Review comment').fill('Thanks, this reads well.');
    await dialog.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'posted' }),
    ).toBeVisible();
    await shoot(`posted-${width}`);
  }
}
