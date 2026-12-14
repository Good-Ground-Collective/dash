import { expect } from '@playwright/test';
import { z } from 'zod';
import type { CaptureProps } from './capture-props.ts';
import { ScreenShot } from './screen-shot.ts';

const questionId = 'c0000000-0000-4000-8000-000000000042';
const studioPath = `/questions/${questionId}`;

const itemsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      asks: z.array(z.object({ questionId: z.string() })).optional(),
    }),
  ),
});

/** Studio for the mockup question: both variants side by side with a pick proposed from a frame, one variant at the wide width, an earlier version, the same link on a phone, which shows the sheet, and the same link once the question is answered, on a desktop and a phone. */
export class QuestionStudioCapture {
  static async capture(props: CaptureProps): Promise<void> {
    const { page, testInfo, missionControl } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `question-studio-${view}-${props.name}.png`,
        testInfo,
      });
    const bar = page.locator('[data-part="studio-top-bar"]');
    const frame = (key: string) =>
      page.locator(`iframe[title^="Benches layout, ${key} "]`);

    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=studio`,
    );
    await page.request.post(`${missionControl}/api/artifacts/__stub/reset`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(studioPath);
    await expect(
      page
        .frameLocator('iframe[title^="Benches layout, A "]')
        .getByRole('heading'),
    ).toBeVisible();
    await page
      .frameLocator('iframe[title^="Benches layout, B "]')
      .getByRole('button', { name: 'Propose Grouped by bench' })
      .click();
    await expect(page.locator('[data-part="studio-proposal"]')).toBeVisible();
    await shoot('compare-desktop');

    await bar.getByRole('button', { name: 'B only', exact: true }).click();
    await bar.getByRole('button', { name: 'Wide', exact: true }).click();
    await expect(frame('A')).toHaveCount(0);
    await expect(
      page
        .frameLocator('iframe[title^="Benches layout, B "]')
        .getByRole('heading'),
    ).toBeVisible();
    await shoot('wide-single-desktop');

    await bar.getByRole('button', { name: 'Compare', exact: true }).click();
    await bar.getByRole('button', { name: 'Compact', exact: true }).click();
    await bar.getByRole('button', { name: 'v3 of 3', exact: true }).click();
    await page.getByRole('menuitem', { name: 'v1', exact: true }).click();
    await expect(page.locator('[data-part="studio-viewing"]')).toBeVisible();
    for (const key of ['A', 'B']) {
      await expect(
        page
          .frameLocator(`iframe[title^="Benches layout, ${key} "]`)
          .getByRole('heading'),
      ).toBeVisible();
    }
    await shoot('older-version-desktop');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('dialog', { name: /^Sheet: / })).toBeVisible();
    await shoot('phone');

    await QuestionStudioCapture.captureAnswered(props);
  }

  private static async captureAnswered(props: CaptureProps): Promise<void> {
    const { page, testInfo } = props;
    const shoot = async (view: string) =>
      ScreenShot.attach({
        page,
        name: `question-studio-${view}-${props.name}.png`,
        testInfo,
      });
    const answered = page.locator('[data-part="studio-answered"]');

    await QuestionStudioCapture.answer(props);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(studioPath);
    await expect(answered).toBeVisible();
    await shoot('answered-desktop');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(answered).toBeVisible();
    await shoot('answered-phone');
  }

  /** Answers the stub's mockup question as the person would from Studio: B, "Grouped by bench". */
  private static async answer(props: CaptureProps): Promise<void> {
    const { page, missionControl } = props;
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/answer-mode?mode=ok`,
    );
    const listed = itemsSchema.parse(
      await (await page.request.get(`${missionControl}/api/needs-you`)).json(),
    );
    const item = listed.items.find(({ asks }) =>
      asks?.some((ask) => ask.questionId === questionId),
    );
    if (item === undefined) {
      throw new Error(
        `The stub lists no item asking the mockup question ${questionId}.`,
      );
    }
    const answered = await page.request.post(
      `${missionControl}/api/needs-you/${item.id}/answer`,
      {
        data: { questionId, answers: [{ selected: ['Grouped by bench'] }] },
      },
    );
    expect(answered.ok()).toBe(true);
  }
}
