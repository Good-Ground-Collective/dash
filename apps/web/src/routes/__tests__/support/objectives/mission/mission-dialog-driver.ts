import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from '#support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from '#support/live/needs-you/question-stack-driver.ts';
import { QuestionStudioDriver } from '#support/live/needs-you/question-studio-driver.ts';
import { missionEpicPath } from '#support/objectives/mission/mission-page-driver.ts';
import { libraryArtifactIds } from '#support/artifacts/artifact-library-samples.ts';
import { chatTaskId } from '#support/tasks/stub-task-chat.ts';

export const missionDialogDriverPropsSchema = z.object({
  page: z
    .custom<Page>((value) => value instanceof Object && 'goto' in value)
    .describe('The signed-in page the person drives.'),
  missionControl: z.url().describe('The stub that serves the objective.'),
});

export type MissionDialogDriverProps = z.input<
  typeof missionDialogDriverPropsSchema
>;

const answersSchema = z.object({
  answers: z.array(
    z.object({
      body: z.object({
        answers: z.array(
          z.object({
            selected: z.array(z.string()),
            other: z.string().optional(),
          }),
        ),
      }),
    }),
  ),
});

/** The dialog over the Mission tab, opened from the chat's card on the mockup question. */
export class MissionDialogDriver {
  /** Frames, comments and the composer, which are the same as on Studio's own page. */
  readonly studio: QuestionStudioDriver;
  private readonly page: Page;
  private readonly briefing: BriefingDriver;

  constructor(props: MissionDialogDriverProps) {
    const { page, missionControl } =
      missionDialogDriverPropsSchema.parse(props);
    this.page = page;
    this.briefing = new BriefingDriver({ page, missionControl });
    const stack = new QuestionStackDriver({
      page,
      missionControl,
      briefing: this.briefing,
    });
    this.studio = new QuestionStudioDriver({
      page,
      missionControl,
      briefing: this.briefing,
      stack,
    });
  }

  dialog(): Locator {
    return this.page.locator('[data-part="studio-dialog"]');
  }

  /** The text the dialog's title gives it as its accessible name. */
  async title(): Promise<string> {
    const titleId = await this.dialog().getAttribute('aria-labelledby');
    const text = await this.page.locator(`[id="${titleId}"]`).textContent();
    return text?.trim() ?? '';
  }

  card(): Locator {
    return this.page.locator('[data-part="chat-decision"]');
  }

  opener(): Locator {
    return this.card().getByRole('button', { name: /^Open (Dense|Plan)/u });
  }

  /** The link of the stream's card for the mockups an open question shows. */
  artifactLink(): Locator {
    return this.page.locator(
      `[data-part="chat-artifact"][data-artifact="${libraryArtifactIds.mockups}"] a`,
    );
  }

  option(name: string): Locator {
    return this.dialog()
      .locator('[data-part="studio-decision-option"]')
      .filter({ hasText: name });
  }

  /** Puts the mockup question of `scenario` in the mission chat and shows the Mission tab. */
  async show(scenario: 'studio' | 'studio-document' = 'studio'): Promise<void> {
    await this.page.setViewportSize({ width: 1440, height: 900 });
    await this.studio.post('tasks/__stub/chat/start?state=running');
    await this.studio.post(`needs-you/__stub/scenario?name=${scenario}`);
    await this.studio.post('needs-you/__stub/answer-mode?mode=ok');
    await this.studio.post('artifacts/__stub/reset');
    await this.studio.post(
      `tasks/__stub/chat/ask?question=${QuestionStudioDriver.QUESTION_ID}`,
    );
    await this.page.request.post(
      `${this.studio.missionControl}/objectives/__stub/mission-chat?state=running&chat=stub`,
    );
    await this.page.goto(missionEpicPath);
    await this.briefing.listening();
  }

  /** Puts the agent's mockups, shown by an open question, in the stream of the Mission tab. */
  async showArtifactCard(): Promise<void> {
    await this.page.setViewportSize({ width: 1440, height: 900 });
    await this.studio.post('tasks/__stub/chat/start?state=running');
    await this.studio.post('needs-you/__stub/scenario?name=mockups');
    await this.studio.post(
      `artifacts/__stub/library?name=few&task=${chatTaskId}`,
    );
    await this.page.request.post(
      `${this.studio.missionControl}/objectives/__stub/mission-chat?state=running&chat=stub`,
    );
    await this.page.goto(missionEpicPath);
    await this.briefing.listening();
  }

  async open(): Promise<void> {
    await this.opener().click();
    await expect(this.dialog()).toBeVisible();
  }

  async answersReceived(): Promise<
    z.infer<typeof answersSchema>['answers'][number]['body']['answers'][]
  > {
    const response = await this.page.request.get(
      `${this.studio.missionControl}/api/needs-you/__stub/answers`,
    );
    const { answers } = answersSchema.parse(await response.json());
    return answers.map(({ body }) => body.answers);
  }
}
