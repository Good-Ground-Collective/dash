import { expect } from '@playwright/test';
import { desktop, phone } from '#support/layout/tap-targets.ts';
import { chatNewerQuestionId } from '#support/tasks/chat/stub-chat-questions.ts';
import type { CaptureProps } from '#support/visual/capture-props.ts';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/** The Mission tab of an epic with a running mission chat, on desktop and a phone. */
export class MissionChatCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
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
    await post('/objectives/__stub/mission-chat?state=running&chat=stub');
    for (const [size, view] of [
      [desktop, 'desktop'],
      [phone, '390'],
    ] as const) {
      await page.setViewportSize(size);
      await page.goto('/objectives/E_passkeys?tab=mission');
      await expect(
        page.getByRole('list', { name: 'Transcript' }),
      ).toContainText('Let me look at the importer.');
      const card = page.locator(
        '[data-part="chat-decision"][data-state="open"]',
      );
      await expect(card.locator('[data-recommended="true"]')).toContainText(
        'Dense table',
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await ScreenShot.attachWindow({
        page,
        name: `objective-mission-chat-${view}-${props.name}.png`,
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
    }
    await post('/api/needs-you/__stub/resolve?item=ask-layout');
    await post('/objectives/__stub/mission-chat?state=none');
    await post('/objectives/__stub/mission?name=none');
    await page.setViewportSize(desktop);
  }
}
