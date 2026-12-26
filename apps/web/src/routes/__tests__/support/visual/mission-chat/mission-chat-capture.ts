import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { chatNewerQuestionId } from '#support/tasks/chat/stub-chat-questions.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { MissionDecisionsCapture } from '#support/visual/mission-chat/mission-decisions-capture.ts';
import { StudioDialogCapture } from '#support/visual/mission-chat/studio-dialog-capture.ts';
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
 * The stream of a running mission chat, with a message waiting for the agent and its decision
 * cards, on an epic's Mission tab and on its task page, on desktop and a phone. Then the dialog
 * opened from a card, and the Decisions panel.
 */
export class MissionChatCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, missionControl } = props;
    const post = async (path: string) =>
      page.request.post(`${missionControl}${path}`);

    await post('/objectives/__stub/scenario?name=populated');
    await post('/objectives/__stub/mission?name=running');
    await post('/api/tasks/__stub/chat/start?state=running');
    await post('/api/needs-you/__stub/scenario?name=empty');
    await post('/api/tasks/__stub/chat/ask?two=1');
    await post(
      `/api/tasks/__stub/chat/close?question=${chatNewerQuestionId}&answer=Yes`,
    );
    await post('/api/needs-you/__stub/open?item=ask-layout');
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
      await MissionChatCapture.missionTab(props, view);
      await MissionChatCapture.taskPage(props, view);
    }
    await post('/api/needs-you/__stub/resolve?item=ask-layout');
    await post('/objectives/__stub/mission-chat?state=none');
    await post('/objectives/__stub/mission?name=none');
    await page.setViewportSize(desktop);
    await StudioDialogCapture.capture(props);
    await MissionDecisionsCapture.capture(props);
  }

  /**
   * The Mission tab at its foot, as a full page, at the open card's recommended option, and at its
   * top.
   */
  private static async missionTab(
    props: CaptureProps,
    view: string,
  ): Promise<void> {
    const { page, testInfo } = props;
    await page.goto('/objectives/E_passkeys?tab=mission');
    await expect(page.getByRole('list', { name: 'Transcript' })).toContainText(
      'Let me look at the importer.',
    );
    await expect(page.getByRole('button', { name: 'Send now' })).toBeVisible();
    await expect(page.locator('[data-part="mission-strip"]')).toBeVisible();
    const card = page.locator('[data-part="chat-decision"][data-state="open"]');
    await expect(card.locator('[data-recommended="true"]')).toContainText(
      'Dense table',
    );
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
    await card
      .locator('[data-recommended="true"]')
      .evaluate((option) => option.scrollIntoView({ block: 'center' }));
    await ScreenShot.attachWindow({
      page,
      name: `chat-decision-recommended-${view}-${props.name}.png`,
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
  }

  /** The same chat on its own task page. */
  private static async taskPage(
    props: CaptureProps,
    view: string,
  ): Promise<void> {
    const { page, testInfo } = props;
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
