import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from '#support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from '#support/live/needs-you/question-stack-driver.ts';
import { QuestionStudioDriver } from '#support/live/needs-you/question-studio-driver.ts';
import { missionEpicPath } from '#support/objectives/mission/mission-page-driver.ts';
import { chatNewerQuestionId } from '#support/tasks/chat/stub-chat-questions.ts';

export const missionDecisionsDriverPropsSchema = z.object({
  page: z
    .custom<Page>((value) => value instanceof Object && 'goto' in value)
    .describe('The signed-in page the person drives.'),
  missionControl: z.url().describe('The stub that serves the objective.'),
});

export type MissionDecisionsDriverProps = z.input<
  typeof missionDecisionsDriverPropsSchema
>;

/** The chat's question with mockups, asked first. */
export const mockupsQuestionId = QuestionStudioDriver.QUESTION_ID;
/** The chat's question about the policy file, asked second. */
export const policyQuestionId = chatNewerQuestionId;
/** The question a subagent of the mission's session asked, which the chat does not list. */
export const boundaryQuestionId = 'c0000000-0000-4000-8000-000000000020';

/** The Decisions panel beside the mission chat, its phone chip and the stubs behind them. */
export class MissionDecisionsDriver {
  readonly stack: QuestionStackDriver;
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly briefing: BriefingDriver;

  constructor(props: MissionDecisionsDriverProps) {
    const { page, missionControl } =
      missionDecisionsDriverPropsSchema.parse(props);
    this.page = page;
    this.missionControl = missionControl;
    this.briefing = new BriefingDriver({ page, missionControl });
    this.stack = new QuestionStackDriver({
      page,
      missionControl,
      briefing: this.briefing,
    });
  }

  panel(): Locator {
    return this.page.locator('[data-part="mission-decisions"]');
  }

  disclosure(): Locator {
    return this.panel().locator('details');
  }

  heading(): Locator {
    return this.panel().getByRole('heading', { name: 'Decisions' });
  }

  count(): Locator {
    return this.panel().locator('[data-part="mission-decisions-count"]');
  }

  rows(): Locator {
    return this.panel().locator('[data-part="mission-decision"]');
  }

  row(questionId: string): Locator {
    return this.panel().locator(`[data-question="${questionId}"]`);
  }

  chip(): Locator {
    return this.page.locator('[data-part="mission-decisions-chip"]');
  }

  card(questionId: string): Locator {
    return this.page.locator(`[id="decision-${questionId}"]`);
  }

  /** Whether what sits at the target's centre is the target, not a bar drawn over it. */
  async uncovered(target: Locator): Promise<boolean> {
    return target.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return hit !== null && element.contains(hit);
    });
  }

  async post(path: string): Promise<void> {
    await this.page.request.post(`${this.missionControl}/api/${path}`);
  }

  /** Shows the Mission tab of a running mission with nothing asked. */
  async showNone(): Promise<void> {
    await this.reset();
    await this.open();
  }

  /** Shows the Mission tab with two questions of the chat that Needs you does not hold yet. */
  async showUnheld(): Promise<void> {
    await this.reset();
    await this.post(
      `tasks/__stub/chat/ask?question=${mockupsQuestionId}&two=1`,
    );
    await this.open();
  }

  /**
   * Shows the Mission tab with two questions of the chat, the first with mockups, and with
   * `subagent` a third that only Needs you holds.
   */
  async show(props: { subagent?: boolean } = {}): Promise<void> {
    await this.reset();
    await this.post(
      `tasks/__stub/chat/ask?question=${mockupsQuestionId}&two=1`,
    );
    await this.post('needs-you/__stub/scenario?name=studio');
    await this.post('needs-you/__stub/open?item=ask-banner');
    if (props.subagent === true) {
      await this.post('needs-you/__stub/open?item=ask-boundary');
    }
    await this.open();
  }

  private async reset(): Promise<void> {
    await this.post('tasks/__stub/chat/start?state=running');
    await this.post('needs-you/__stub/scenario?name=empty');
    await this.post('needs-you/__stub/answer-mode?mode=ok');
    await this.post('artifacts/__stub/reset');
    await this.objectives('mission?name=running');
    await this.objectives('mission-chat?state=running&chat=stub');
  }

  private async open(): Promise<void> {
    await this.page.goto(missionEpicPath);
    await this.briefing.listening();
  }

  private async objectives(path: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/${path}`,
    );
  }
}
