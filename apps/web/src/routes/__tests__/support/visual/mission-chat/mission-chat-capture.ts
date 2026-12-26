import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';
import { chatTaskId, chatThreadId } from '#support/tasks/stub-task-chat.ts';

const reply = [
  'The importer reads **one row at a time**, so it is *slow*:',
  '',
  '- it opens a transaction per row',
  '- it never batches `insert`',
  '',
  '```',
  'for (const row of rows) await insert(row);',
  '```',
  '',
  'See [the batching guide](https://example.com/batching).',
].join('\n');

/**
 * The stream of a running mission chat, with a message waiting for the agent, on an epic's Mission
 * tab and on its task page, on desktop and a phone.
 */
export class MissionChatCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl } = props;
    const post = async (path: string) =>
      page.request.post(`${missionControl}${path}`);

    await post('/objectives/__stub/scenario?name=populated');
    await post('/objectives/__stub/mission?name=running');
    await post('/api/tasks/__stub/chat/start?state=running');
    await post(
      `/api/tasks/__stub/chat/says?text=${encodeURIComponent(reply)}&silent=1`,
    );
    await post('/objectives/__stub/mission-chat?state=running&chat=stub');
    await page.request.post(
      `${missionControl}/api/tasks/${chatTaskId}/messages`,
      { data: { text: 'Try a smaller batch first' } },
    );
    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await MissionChatCapture.shoot(props, view);
    }
    await post('/objectives/__stub/mission-chat?state=none');
    await post('/objectives/__stub/mission?name=none');
    await page.setViewportSize(desktop);
  }

  /** The Mission tab, the top of its transcript and the chat's task page, at one viewport. */
  private static async shoot(props: CaptureProps, view: string): Promise<void> {
    const { page, testInfo } = props;
    await page.goto('/objectives/E_passkeys?tab=mission');
    await expect(page.getByRole('list', { name: 'Transcript' })).toContainText(
      'Let me look at the importer.',
    );
    await expect(page.getByRole('button', { name: 'Send now' })).toBeVisible();
    await expect(page.locator('[data-part="mission-strip"]')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await ScreenShot.attachWindow({
      page,
      name: `objective-mission-chat-${view}-${props.name}.png`,
      testInfo,
    });
    await ScreenShot.attach({
      page,
      name: `objective-mission-tab-${view}-${props.name}.png`,
      testInfo,
    });
    await page
      .getByRole('list', { name: 'Transcript' })
      .evaluate((list) => (list.scrollTop = 0));
    await ScreenShot.attachWindow({
      page,
      name: `objective-mission-chat-top-${view}-${props.name}.png`,
      testInfo,
    });

    await page.goto(`/tasks/${chatThreadId}`);
    await expect(page.getByRole('list', { name: 'Transcript' })).toContainText(
      'the batching guide',
    );
    await ScreenShot.attachWindow({
      page,
      name: `task-chat-stream-${view}-${props.name}.png`,
      testInfo,
    });
  }
}
