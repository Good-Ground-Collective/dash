import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { chatThreadId } from '#support/tasks/stub-task-chat.ts';
import { tokenWaitThreadId } from '#support/tasks/stub-task-threads.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/**
 * A research task and a chat waiting for a Claude token, on the Tasks list and each one's thread
 * page, and the chat as an epic's mission on its Mission tab, on desktop and a phone. It leaves the
 * stub's chat started and queued, and no mission chat on the epic.
 */
export class TaskWaitingCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl } = props;
    await page.request.post(
      `${missionControl}/api/tasks/__stub/chat/start?state=queued&waitingFor=claude_token`,
    );
    for (const path of [
      'scenario?name=populated',
      'mission?name=none',
      'mission-chat?state=queued&chat=stub',
    ]) {
      await page.request.post(`${missionControl}/objectives/__stub/${path}`);
    }

    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      for (const [shot, path] of [
        ['tasks', '/tasks'],
        ['task-thread', `/tasks/${tokenWaitThreadId}`],
        ['task-chat', `/tasks/${chatThreadId}`],
      ] as const) {
        await page.goto(path);
        const waiting = page.getByText('Waiting for a Claude token');
        await expect(waiting).toBeVisible();
        await waiting.scrollIntoViewIfNeeded();
        await ScreenShot.attachWindow({
          page,
          name: `${shot}-waiting-for-token-${view}-${props.name}.png`,
          testInfo: props.testInfo,
        });
      }
      await TaskWaitingCapture.missionTab(props, view);
    }

    await page.request.post(
      `${missionControl}/objectives/__stub/mission-chat?state=none`,
    );
    await page.setViewportSize(desktop);
  }

  private static async missionTab(
    props: CaptureProps,
    view: string,
  ): Promise<void> {
    const { page, testInfo } = props;
    await page.goto('/objectives/E_passkeys?tab=mission');
    for (const part of ['mission-strip', 'mission-chat']) {
      await expect(page.locator(`[data-part="${part}"]`)).toContainText(
        'Waiting for a Claude token',
      );
    }
    await ScreenShot.attach({
      page,
      name: `objective-mission-tab-waiting-for-token-${view}-${props.name}.png`,
      testInfo,
    });
  }
}
