import {
  expect,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from '#support/live/briefings/briefing-driver.ts';
import { QuestionStackDriver } from '#support/live/needs-you/question-stack-driver.ts';

const postedSchema = z.object({
  posted: z.array(
    z.object({ artifactId: z.string(), version: z.number(), body: z.string() }),
  ),
});

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

const titles = { A: 'A · Dense table', B: 'B · Grouped by bench' } as const;

/** The Studio page for the stub's mockup question, driven by clicking and typing as the person does. */
export class QuestionStudioDriver {
  readonly page: Page;
  readonly missionControl: string;
  readonly stack: QuestionStackDriver;
  private readonly briefing: BriefingDriver;

  constructor(props: {
    page: Page;
    missionControl: string;
    briefing: BriefingDriver;
    stack: QuestionStackDriver;
  }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
    this.briefing = props.briefing;
    this.stack = props.stack;
  }

  studio(): ReturnType<Page['locator']> {
    return this.page.locator('[data-part="studio"]');
  }

  topBar(): ReturnType<Page['locator']> {
    return this.page.locator('[data-part="studio-top-bar"]');
  }

  rail(): ReturnType<Page['getByRole']> {
    return this.page.getByRole('complementary', { name: 'Answer' });
  }

  column(key: 'A' | 'B'): ReturnType<Page['locator']> {
    return this.page.locator(
      `[data-part="studio-frame"][data-variant="${key}"]`,
    );
  }

  iframe(key: 'A' | 'B'): ReturnType<Page['locator']> {
    return this.page.locator(`iframe[title="Benches layout, ${titles[key]}"]`);
  }

  frame(key: 'A' | 'B'): ReturnType<Page['frameLocator']> {
    return this.page.frameLocator(
      `iframe[title="Benches layout, ${titles[key]}"]`,
    );
  }

  option(name: RegExp | string): ReturnType<Page['getByRole']> {
    return this.rail().getByRole('button', { name });
  }

  send(): ReturnType<Page['getByRole']> {
    return this.rail().getByRole('button', { name: /^Send( to \w+)?$/u });
  }

  later(): ReturnType<Page['getByRole']> {
    return this.rail().getByRole('button', { name: 'Later' });
  }

  status(): ReturnType<Page['locator']> {
    return this.rail().locator('[data-part="studio-proposal"]');
  }

  async post(path: string): Promise<void> {
    await this.page.request.post(`${this.missionControl}/api/${path}`);
  }

  async open(
    props: { size?: { width: number; height: number } } = {},
  ): Promise<void> {
    await this.page.setViewportSize(props.size ?? { width: 1440, height: 900 });
    await this.stack.post('scenario?name=studio');
    await this.stack.post('answer-mode?mode=ok');
    await this.post('artifacts/__stub/reset');
    await this.page.goto(`/questions/${QuestionStudioDriver.QUESTION_ID}`);
    await this.briefing.listening();
  }

  async posted(): Promise<z.infer<typeof postedSchema>['posted']> {
    const response = await this.page.request.get(
      `${this.missionControl}/api/artifacts/__stub/posted`,
    );
    return postedSchema.parse(await response.json()).posted;
  }

  async overflow(): Promise<number> {
    return this.stack.overflow();
  }

  async expectFrames(): Promise<void> {
    await expect(this.frame('A').getByRole('heading')).toBeVisible();
  }

  static readonly QUESTION_ID = 'c0000000-0000-4000-8000-000000000042';

  static readonly VERSION_IDS = {
    v1: 'e0000000-0000-4000-8000-000000000401',
    v3: 'e0000000-0000-4000-8000-000000000403',
    v4: 'e0000000-0000-4000-8000-000000000404',
  } as const;

  /** A signed-in page of its own for the project's Mission Control stub. */
  static async begin(props: {
    browser: Browser;
    baseURL: string | undefined;
    testInfo: TestInfo;
  }): Promise<QuestionStudioDriver> {
    const missionControl = projectSettingsSchema.parse(
      props.testInfo.project.metadata,
    ).missionControlUrl;
    const context = await props.browser.newContext({
      baseURL: props.baseURL ?? '',
    });
    const page = await context.newPage();
    const briefing = new BriefingDriver({ page, missionControl });
    const stack = new QuestionStackDriver({ page, missionControl, briefing });
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
    return new QuestionStudioDriver({ page, missionControl, briefing, stack });
  }
}
