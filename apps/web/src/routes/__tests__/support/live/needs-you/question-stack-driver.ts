import { expect, type Page } from '@playwright/test';
import { z } from 'zod';
import type { BriefingDriver } from '#support/live/briefings/briefing-driver.ts';

const receivedSchema = z.object({
  answers: z.array(
    z.object({
      itemId: z.string(),
      body: z.object({
        questionId: z.string(),
        answers: z.array(
          z.object({
            selected: z.array(z.string()),
            other: z.string().optional(),
          }),
        ),
        decision: z
          .object({
            behavior: z.enum(['allow', 'deny']),
            note: z.string().optional(),
          })
          .optional(),
      }),
    }),
  ),
});

/** The question stack, answered by tapping and typing, as the person sees it. */
export class QuestionStackDriver {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly briefing: BriefingDriver;

  constructor(props: {
    page: Page;
    missionControl: string;
    briefing: BriefingDriver;
  }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
    this.briefing = props.briefing;
  }

  dialog(): ReturnType<Page['getByRole']> {
    return this.page.getByRole('dialog', { name: 'Questions' });
  }

  variant(key: 'A' | 'B'): ReturnType<Page['locator']> {
    return this.dialog().locator(`[data-variant="${key}"]`);
  }

  counter(): ReturnType<Page['locator']> {
    return this.dialog().locator('[aria-live="polite"]');
  }

  option(name: RegExp | string, pressed?: boolean) {
    const filter = pressed === undefined ? { name } : { name, pressed };
    return this.dialog().getByRole('button', filter);
  }

  send(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', { name: 'Send', exact: true });
  }

  moveOn(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', { name: 'Move on', exact: true });
  }

  status(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('status');
  }

  allowOnce(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', {
      name: 'Allow once',
      exact: true,
    });
  }

  deny(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', { name: 'Deny', exact: true });
  }

  sendDenial(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('button', { name: 'Send denial' });
  }

  denialNote(): ReturnType<Page['getByRole']> {
    return this.dialog().getByRole('textbox');
  }

  command(): ReturnType<Page['locator']> {
    return this.dialog().locator('[data-part="permission-command"]');
  }

  async post(path: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/needs-you/__stub/${path}`,
    );
  }

  async open(mode = 'ok', scenario = 'asks'): Promise<void> {
    await this.page.setViewportSize({ width: 1280, height: 800 });
    await this.post(`scenario?name=${scenario}`);
    await this.post(`answer-mode?mode=${mode}`);
    await this.page.goto('/');
    await this.briefing.listening();
    await this.page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .click();
    await expect(this.dialog()).toBeVisible();
  }

  async received(): Promise<z.infer<typeof receivedSchema>['answers']> {
    const response = await this.page.request.get(
      `${this.missionControl}/api/needs-you/__stub/answers`,
    );
    return receivedSchema.parse(await response.json()).answers;
  }

  async close(
    query: string,
    questionId = 'c0000000-0000-4000-8000-000000000012',
  ): Promise<void> {
    await this.post(`close?question=${questionId}&${query}`);
  }

  /** Resolves the named item the way Mission Control does before any `question.closed` arrives. */
  async resolve(item: string): Promise<void> {
    await this.post(`resolve?item=${item}`);
  }

  async answerLayoutAndColumns(): Promise<void> {
    await this.option(/Dense table/u).click();
    await this.option('1 Tool').click();
    await this.option('4 Started').click();
  }

  /** How far the footer's buttons reach below the viewport, so 0 or less when the whole footer is on screen. Throws when the footer has no buttons. */
  async footerBelowViewport(): Promise<number> {
    const overhangs = await this.dialog()
      .locator('footer button')
      .evaluateAll((nodes) =>
        nodes.map(
          (node) => node.getBoundingClientRect().bottom - window.innerHeight,
        ),
      );
    if (overhangs.length === 0) {
      throw new Error('footerBelowViewport: no footer button found');
    }
    return Math.max(...overhangs);
  }

  async overflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}
