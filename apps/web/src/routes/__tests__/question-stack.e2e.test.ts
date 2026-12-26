import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';
import { QuestionActionsDriver } from '#support/live/needs-you/actions/question-actions-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The Needs you bubble and the question stack it opens, as the person sees them. */
class Stack {
  static dialog(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Questions' });
  }

  static popover(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Needs you' });
  }

  static counter(): ReturnType<Page['locator']> {
    return Stack.dialog().locator('[aria-live="polite"]');
  }

  static async scenario(name: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=${name}`,
    );
  }

  static async openFromBubble(): Promise<void> {
    await page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .click();
    await expect(Stack.dialog()).toBeVisible();
  }

  static async openScenario(name: string): Promise<void> {
    await Stack.scenario(name);
    await page.goto('/');
    await briefing.listening();
    await Stack.openFromBubble();
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
  briefing = new BriefingDriver({ page, missionControl });
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test.afterEach(async () => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('with no open question the bubble keeps its popover', async () => {
  await Stack.scenario('several');
  await page.goto('/');
  await briefing.listening();

  await page.getByRole('button', { name: /^Needs you, \d+ waiting$/u }).click();

  await expect(Stack.popover()).toBeVisible();
  await expect(Stack.dialog()).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('the bubble opens a centred modal over a scrim, not the popover', async () => {
  await Stack.scenario('asks');
  await page.goto('/');
  await briefing.listening();

  await Stack.openFromBubble();

  await expect(Stack.popover()).toHaveCount(0);
  await expect(Stack.counter()).toHaveText('1 of 2');
  await expect(
    Stack.dialog().getByRole('button', { name: 'Close' }),
  ).toBeVisible();
  const box = await Stack.dialog().boundingBox();
  const centre = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  expect(Math.abs(centre - 640)).toBeLessThan(2);
  expect(box?.width).toBeLessThanOrEqual(680);
  const layers = await page.evaluate(() => {
    const z = (selector: string): number =>
      Number.parseInt(
        getComputedStyle(document.querySelector(selector) ?? document.body)
          .zIndex,
        10,
      );
    return { scrim: z('[data-dialog-overlay]'), modal: z('[role="dialog"]') };
  });
  expect(layers.modal).toBeGreaterThan(layers.scrim);
  expect(layers.scrim).toBeGreaterThan(50);
  await page.keyboard.press('Escape');
  await expect(Stack.dialog()).toBeHidden();
});

test('the push link opens the stack on arrival', async () => {
  await page.goto('/?needsYou=open');
  await briefing.listening();

  await expect(Stack.dialog()).toBeVisible();
  await expect(Stack.popover()).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('a card shows who asked, the links, safe context and every question', async () => {
  await page.goto('/');
  await briefing.listening();
  await Stack.openFromBubble();
  const dialog = Stack.dialog();

  await expect(dialog).toContainText('otter');
  await expect(dialog).toContainText('claude-code · mac-mini · asked');
  for (const chip of ['dash', 'feat/109-bench-sessions', '#109', 'PR #412']) {
    await expect(
      dialog.locator('[data-part="question-chip"]', { hasText: chip }).first(),
    ).toBeVisible();
  }
  await expect(
    dialog.locator('[data-part="question-context"] code'),
  ).toHaveText('Tool');
  await expect(dialog.locator('[data-part="question-context"] li')).toHaveCount(
    2,
  );
  await expect(
    dialog.getByText('Which layout should the Benches page use for sessions?'),
  ).toBeVisible();
  await expect(dialog.getByText('Which columns should it show?')).toBeVisible();
  await expect(dialog.getByText('Pick any')).toBeVisible();
  await expect(dialog.getByText('Recommended')).toHaveCount(1);
  await expect(
    dialog.getByRole('button', { name: 'Something else…' }),
  ).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Later' })).toBeVisible();
  const preview = dialog.getByLabel('Preview of Dense table');
  await expect(preview).toContainText('SESSIONS');
  const list = await dialog.locator('ul.options').first().boundingBox();
  const panel = await preview.boundingBox();
  expect((panel?.x ?? 0) > (list?.x ?? 0) + (list?.width ?? 0) - 1).toBe(true);
});

test('next and previous step through the cards and wrap', async () => {
  const dialog = Stack.dialog();

  await dialog.getByRole('button', { name: 'Next question' }).click();

  await expect(Stack.counter()).toHaveText('2 of 2');
  await expect(dialog).toContainText('heron');
  await expect(dialog).toContainText('Call it .github/merge-policy.yml?');

  await dialog.getByRole('button', { name: 'Next question' }).click();
  await expect(Stack.counter()).toHaveText('1 of 2');

  await dialog.getByRole('button', { name: 'Previous question' }).click();
  await expect(Stack.counter()).toHaveText('2 of 2');
});

test('a question shows its detail under the line that asks', async () => {
  const question = Stack.dialog().locator('[data-part="question-text"]');

  await expect(question.locator('p').first()).toHaveText(
    'Call it .github/merge-policy.yml?',
  );
  await expect(question.locator('li')).toHaveText('Yes works');
  await expect(question.locator('strong')).toHaveText('Yes');
});

test('raw HTML in the context stays literal and a link shows its text and address', async () => {
  const context = Stack.dialog().locator('[data-part="question-context"]');

  await expect(context).toContainText('<img src=x onerror=alert(1)>');
  await expect(context.locator('img')).toHaveCount(0);
  await expect(context).toContainText(
    'the policy (https://example.com/merge-policy.md)',
  );
  await expect(context.locator('a')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('at 390px the stack is full screen with no horizontal scroll and 44px targets', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await briefing.listening();
  await Stack.openFromBubble();

  const box = await Stack.dialog().boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
  expect(await Stack.overflow()).toBeLessThanOrEqual(0);
  for (const name of ['Previous question', 'Next question', 'Close']) {
    const target = await Stack.dialog()
      .getByRole('button', { name })
      .boundingBox();
    expect(target?.width).toBeGreaterThanOrEqual(44);
    expect(target?.height).toBeGreaterThanOrEqual(44);
  }
  const panel = await Stack.dialog()
    .getByLabel('Preview of Dense table')
    .boundingBox();
  const options = await Stack.dialog()
    .locator('ul.options')
    .first()
    .boundingBox();
  expect(panel?.y).toBeGreaterThan(
    (options?.y ?? 0) + (options?.height ?? 0) - 1,
  );
  await page.keyboard.press('Escape');
});

test('one item with several open questions shows one card for each, and the counter counts them', async () => {
  await Stack.scenario('many-asks');
  await page.goto('/');
  await briefing.listening();

  await Stack.openFromBubble();

  const dialog = Stack.dialog();
  await expect(Stack.counter()).toHaveText('1 of 2');
  await expect(dialog).toContainText('finch');
  await expect(dialog).toContainText('Ship the table behind a flag?');

  await dialog.getByRole('button', { name: 'Next question' }).click();

  await expect(Stack.counter()).toHaveText('2 of 2');
  await expect(dialog).toContainText('finch');
  await expect(
    dialog.getByText('Which layout should the Benches page use for sessions?'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
});

test('repeated option labels and repeated question text all render without an error', async () => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await Stack.scenario('repeats');
  await page.goto('/');
  await briefing.listening();

  await Stack.openFromBubble();

  const dialog = Stack.dialog();
  await expect(dialog.getByText('Which one?')).toHaveCount(2);
  await expect(dialog.locator('li.option')).toHaveCount(4);
  await expect(dialog.getByText('Same', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText('first copy')).toBeVisible();
  await expect(dialog.getByText('second copy')).toBeVisible();
  await expect(dialog.getByText('Beta')).toBeVisible();
  expect(errors).toEqual([]);
  await page.keyboard.press('Escape');
});

test('action links open in a new tab, above the options', async () => {
  await Stack.openScenario('actions');

  await QuestionActionsDriver.expectShown(Stack.dialog());
  await page.keyboard.press('Escape');
});

test('at 390px the action links fit the card and are 44px tall', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await Stack.openScenario('actions');

  expect(await Stack.overflow()).toBeLessThanOrEqual(0);
  await QuestionActionsDriver.expectFits({
    dialog: Stack.dialog(),
    width: 390,
  });
  await page.keyboard.press('Escape');
});

test('an ask without actions shows none', async () => {
  await Stack.openScenario('asks');

  await expect(QuestionActionsDriver.links(Stack.dialog())).toHaveCount(0);
  await page.keyboard.press('Escape');
});
