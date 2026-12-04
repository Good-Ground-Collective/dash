import {
  expect,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const sentSchema = z.object({
  id: z.string(),
  event: z.string(),
  body: z.string().optional(),
  commitId: z.string(),
  idempotencyKey: z.uuid(),
});
const postedSchema = z.object({
  reviews: z.array(sentSchema),
  attempts: z.array(sentSchema.extend({ status: z.number() })),
});

const reviewPagePropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url(),
});

type ReviewPageProps = z.input<typeof reviewPagePropsSchema>;

interface StubChoice {
  scenario?: string;
  headSha?: string;
}

/** The review bar and dialog of the pull request page, and the stub behind them. */
export class ReviewPage {
  readonly page: Page;
  readonly missionControl: string;

  constructor(props: ReviewPageProps) {
    const valid = reviewPagePropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.missionControl;
  }

  /** The stubs as every test starts: the populated feed, normal details, no moved head, the `allowed` scenario. */
  async reset(feed = 'populated'): Promise<void> {
    const { request } = this.page;
    const github = `${this.missionControl}/integrations/github`;
    await request.post(`${github}/__stub/feed?name=${feed}`);
    await request.post(`${github}/__stub/pull-details?name=normal`);
    await request.post(
      `${this.missionControl}/objectives/__stub/scenario?name=populated`,
    );
    await this.scenario('allowed');
  }

  async scenario(name: string): Promise<void> {
    await this.choose({ scenario: name });
  }

  /** Moves the head of every pull request, in the feed and in the review state, so a page that reloads sees the new head. */
  async moveHead(sha: string): Promise<void> {
    const github = `${this.missionControl}/integrations/github`;
    await this.page.request.post(`${github}/__stub/feed-head?sha=${sha}`);
    await this.choose({ headSha: sha });
  }

  async open(id: string): Promise<void> {
    await this.page.goto(`/github/pulls/${encodeURIComponent(id)}`);
    await expect(this.bar()).toBeVisible();
  }

  /** Goes to another pull request the way a link inside the app does, without loading a new document. */
  async openInApp(id: string): Promise<void> {
    await this.page.evaluate((target) => {
      const link = document.createElement('a');
      link.href = `/github/pulls/${encodeURIComponent(target)}`;
      link.textContent = 'go';
      document.body.append(link);
      link.click();
    }, id);
    await this.page.waitForURL(`**/github/pulls/${encodeURIComponent(id)}`);
    await expect(this.bar()).toBeVisible();
  }

  /** The reviews the stub took. */
  async posted() {
    return (await this.sent()).reviews;
  }

  /** Every post the stub got, refused or not, with the status it answered. */
  async attempts() {
    return (await this.sent()).attempts;
  }

  bar(): Locator {
    return this.page.getByRole('group', { name: 'Review' });
  }

  dialog(): Locator {
    return this.page.getByRole('dialog');
  }

  posts(): Locator {
    return this.page.getByRole('status').filter({ hasText: 'posted' });
  }

  action(name: string): Locator {
    return this.bar().getByRole('button', { name });
  }

  confirm(name: string): Locator {
    return this.dialog().getByRole('button', { name, exact: true });
  }

  async overflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  private async choose(choice: StubChoice): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/integrations/github/pulls/__stub/reviews`,
      { data: choice },
    );
  }

  private async sent() {
    const response = await this.page.request.get(
      `${this.missionControl}/integrations/github/pulls/__stub/reviews`,
    );
    return postedSchema.parse(await response.json());
  }

  /** Signs a fresh browser context in and keeps its page for the tests. */
  static async start(props: {
    browser: Browser;
    baseURL: string | undefined;
    testInfo: TestInfo;
  }): Promise<ReviewPage> {
    const { missionControlUrl } = projectSettingsSchema.parse(
      props.testInfo.project.metadata,
    );
    const context = await props.browser.newContext({
      baseURL: props.baseURL ?? '',
    });
    const review = new ReviewPage({
      page: await context.newPage(),
      missionControl: missionControlUrl,
    });
    await review.page.request.post(
      `${missionControlUrl}/api/auth/__stub/reset`,
    );
    await review.page.request.post(
      `${missionControlUrl}/api/auth/__stub/sign-in`,
    );
    return review;
  }
}
