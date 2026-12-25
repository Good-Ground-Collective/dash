import { expect, type Locator, type Page } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

const sizes = [
  { width: 'desktop', size: desktop },
  { width: '390', size: phone },
] as const;

/** The Invites panel, its dialogs, and `/invite` in each state, at desktop width and on a phone. */
export class InviteCapture {
  static async capture(
    props: CaptureProps & { theme: string; mode: string },
  ): Promise<void> {
    for (const { width, size } of sizes) {
      await props.page.setViewportSize(size);
      await InviteCapture.panel(props, width);
      await InviteCapture.links(props, width);
    }
    await props.page.setViewportSize(desktop);
  }

  private static async panel(
    props: CaptureProps & { theme: string; mode: string },
    width: string,
  ): Promise<void> {
    const { page } = props;
    await InviteCapture.signIn(props);
    await page.goto('/settings/workspace/invites');
    await expect(page.getByText('No invites')).toBeVisible();
    await page.waitForLoadState('networkidle');

    await page.getByRole('button', { name: 'Invite', exact: true }).click();
    await InviteCapture.shootDialog(props, 'Invite', `invites-role-${width}`);
    await page.getByRole('button', { name: 'Create link' }).click();
    await expect(
      page.getByRole('textbox', { name: 'Invite link' }),
    ).toBeVisible();
    await InviteCapture.shootDialog(
      props,
      'Invite link',
      `invites-reveal-${width}`,
    );
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Invite', exact: true }).click();
    await page.getByRole('radio', { name: 'Owner' }).click();
    await page.getByRole('button', { name: 'Create link' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Owner' }),
    ).toBeVisible();
    await InviteCapture.shoot(props, `invites-rows-${width}`);

    await InviteCapture.stub(
      props,
      '/api/workspaces/__stub/scenario?name=member',
    );
    await page.goto('/settings/workspace/invites');
    await expect(page.getByText('You can’t manage invites')).toBeVisible();
    await InviteCapture.shoot(props, `invites-not-allowed-${width}`);
  }

  private static async links(
    props: CaptureProps & { theme: string; mode: string },
    width: string,
  ): Promise<void> {
    const { page } = props;
    const open = async (token: string, title: string, view: string) => {
      await page.goto('about:blank');
      await page.goto(`/invite#${token}`);
      await expect(
        page.getByRole('heading', { level: 1, name: title }),
      ).toBeVisible();
      await InviteCapture.shoot(props, `invite-${view}-${width}`);
    };

    await InviteCapture.signIn(props);
    await open('stub-invite-open', 'ThinkLP Staging', 'signed-in');
    await page.context().clearCookies({ name: 'better-auth.session_token' });
    await open('stub-invite-open', 'Join ThinkLP Staging', 'new-person');
    await open('stub-invite-expired', 'This invite has expired', 'expired');
    await open('stub-invite-used', 'This invite has been used', 'used');
    await open('stub-invite-revoked', 'This invite was revoked', 'revoked');
  }

  /** A fresh stub with a signed-in owner in the theme being captured. */
  private static async signIn(
    props: CaptureProps & { theme: string; mode: string },
  ): Promise<void> {
    const { page, theme, mode } = props;
    await InviteCapture.stub(props, '/api/auth/__stub/reset');
    await InviteCapture.stub(props, '/api/auth/__stub/sign-in');
    await page.request.post(
      `${props.missionControl}/api/auth/appearance/update`,
      { data: { theme, mode } },
    );
  }

  private static async stub(
    props: { page: Page; missionControl: string },
    path: string,
  ): Promise<void> {
    await props.page.request.post(`${props.missionControl}${path}`);
  }

  private static async shoot(
    props: CaptureProps & { theme: string; mode: string },
    view: string,
  ): Promise<void> {
    const { page, testInfo, theme, mode } = props;
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await ScreenShot.attachWindow({
      page,
      name: `${view}-${theme}-${mode}.png`,
      testInfo,
    });
  }

  /** Waits until nothing paints over the dialog, which takes its stacking order a frame after it appears. */
  private static async shootDialog(
    props: CaptureProps & { theme: string; mode: string },
    title: string,
    view: string,
  ): Promise<void> {
    const dialog = props.page.getByRole('dialog', {
      name: title,
      exact: true,
    });
    await expect.poll(() => InviteCapture.isOnTop(dialog)).toBe(true);
    await InviteCapture.shoot(props, view);
  }

  private static async isOnTop(dialog: Locator): Promise<boolean> {
    return dialog.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const bodyPointerEvents = document.body.style.pointerEvents;

      document.body.style.pointerEvents = 'auto';
      const topmost = document.elementFromPoint(box.left + 8, box.top + 8);
      document.body.style.pointerEvents = bodyPointerEvents;

      return element.contains(topmost);
    });
  }
}
