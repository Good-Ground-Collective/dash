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
    z.object({
      artifactId: z.string(),
      version: z.number(),
      body: z.string(),
      variantKey: z.string().optional(),
      anchor: z
        .object({ selector: z.string(), textSnippet: z.string() })
        .optional(),
      textAnchor: z
        .object({
          quote: z.string(),
          prefix: z.string(),
          suffix: z.string(),
          sourceLines: z.object({ start: z.number(), end: z.number() }),
        })
        .optional(),
    }),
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

  /** The frame of variant `key` of the artifact titled `title`. */
  iframeOf(props: {
    title: string;
    key: 'A' | 'B';
  }): ReturnType<Page['locator']> {
    return this.page.locator(
      `iframe[title="${props.title}, ${titles[props.key]}"]`,
    );
  }

  frame(key: 'A' | 'B'): ReturnType<Page['frameLocator']> {
    return this.page.frameLocator(
      `iframe[title="Benches layout, ${titles[key]}"]`,
    );
  }

  /** The frame of the `document` the `studio-document` scenario shows. */
  documentFrame(): ReturnType<Page['frameLocator']> {
    return this.page.frameLocator('iframe[title="Rollout notes, Plan"]');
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

  /** The Comment button in Studio's top bar. */
  commentButton(): ReturnType<Page['getByRole']> {
    return this.topBar().getByRole('button', { name: 'Comment', exact: true });
  }

  pickerBar(): ReturnType<Page['locator']> {
    return this.page.locator('[data-part="picker-bar"]');
  }

  composer(): ReturnType<Page['locator']> {
    return this.page.locator('[data-part="comment-composer"]');
  }

  /** The sheet that stands in for Studio below 40rem. */
  phoneSheet(): ReturnType<Page['getByRole']> {
    return this.page.getByRole('dialog', {
      name: 'Sheet: Which layout should the Benches page use?',
    });
  }

  phoneCommentToggle(): ReturnType<Page['getByRole']> {
    return this.phoneSheet().getByRole('button', { name: 'Comment…' });
  }

  /** The bottom sheet the phone's comment form is in. */
  phoneComposer(): ReturnType<Page['locator']> {
    return this.page.locator('[data-part="comment-bottom-sheet"]');
  }

  /** The numbered pin the phone sheet's one frame draws. */
  phonePin(number: number): ReturnType<Page['locator']> {
    return this.page
      .frameLocator('iframe')
      .locator('.pin', { hasText: String(number) });
  }

  /** The numbered pin the frame of `key` draws for the comment numbered `number`. */
  pin(key: 'A' | 'B', number: number): ReturnType<Page['locator']> {
    return this.frame(key).locator('.pin', { hasText: String(number) });
  }

  /** The mark a document's frame draws on the passage commented as number `number`. */
  documentPin(number: number): ReturnType<Page['locator']> {
    return this.documentFrame().locator('dash-text-overlay .pin', {
      hasText: String(number),
    });
  }

  /** The offer to comment on the selected passage, with its quote. */
  selectionBar(): ReturnType<Page['locator']> {
    return this.page.locator('[data-part="selection-bar"]');
  }

  /** Has Mission Control announce a comment on the passage `quote` of the document, made on `version`, as another person or the agent would. */
  async arrivePassage(props: {
    quote: string;
    version: number;
  }): Promise<void> {
    await this.post(
      `artifacts/__stub/arrive-passage?quote=${encodeURIComponent(props.quote)}&version=${props.version}&variant=reading`,
    );
  }

  /** Selects `text` inside the first element of the document frame that `selector` finds, as a person dragging across it or the phone's selection handles would. */
  async selectPassage(props: {
    selector: string;
    text: string;
  }): Promise<void> {
    await this.documentFrame()
      .locator(props.selector)
      .first()
      .evaluate((element, text) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (
          let node = walker.nextNode();
          node !== null;
          node = walker.nextNode()
        ) {
          const at = node instanceof Text ? node.data.indexOf(text) : -1;
          if (node instanceof Text && at !== -1) {
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + text.length);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
            return;
          }
        }
        throw new Error(`No text “${text}” in the element.`);
      }, props.text);
  }

  /** The rail's thread for the comment numbered `number`. */
  thread(number: number): ReturnType<Page['locator']> {
    return this.rail().locator(`[data-thread-number="${number}"]`);
  }

  /** Picks the element at `selector` in the frame of `key`, then writes and posts a comment on it. */
  async comment(props: {
    key: 'A' | 'B';
    selector: string;
    body: string;
  }): Promise<void> {
    await this.frame(props.key).locator(props.selector).click();
    await this.composer().getByRole('textbox').fill(props.body);
    await this.composer().getByRole('button', { name: 'Comment' }).click();
    await expect(this.composer()).toHaveCount(0);
  }

  async post(path: string): Promise<void> {
    await this.page.request.post(`${this.missionControl}/api/${path}`);
  }

  async open(
    props: {
      size?: { width: number; height: number };
      scenario?:
        | 'studio'
        | 'studio-two'
        | 'studio-single'
        | 'studio-document'
        | 'studio-blank-variant'
        | 'studio-then-plain'
        | 'studio-then-mockups';
      query?: string;
    } = {},
  ): Promise<void> {
    await this.page.setViewportSize(props.size ?? { width: 1440, height: 900 });
    await this.stack.post(`scenario?name=${props.scenario ?? 'studio'}`);
    await this.stack.post('answer-mode?mode=ok');
    await this.post('artifacts/__stub/reset');
    await this.page.goto(
      `/questions/${QuestionStudioDriver.QUESTION_ID}${props.query ?? ''}`,
    );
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

  static readonly SECOND_ARTIFACT_ID = 'd0000000-0000-4000-8000-000000000043';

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
    /** Whether the page has a touchscreen, so `tap` sends touch pointer events. */
    touch?: boolean;
  }): Promise<QuestionStudioDriver> {
    const missionControl = projectSettingsSchema.parse(
      props.testInfo.project.metadata,
    ).missionControlUrl;
    const context = await props.browser.newContext({
      baseURL: props.baseURL ?? '',
      hasTouch: props.touch ?? false,
    });
    const page = await context.newPage();
    const briefing = new BriefingDriver({ page, missionControl });
    const stack = new QuestionStackDriver({ page, missionControl, briefing });
    await page.request.post(`${missionControl}/api/auth/__stub/reset`);
    await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
    return new QuestionStudioDriver({ page, missionControl, briefing, stack });
  }
}
