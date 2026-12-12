import { expect, type Page, test, type TestInfo } from '@playwright/test';
import { z } from 'zod';
import { TapTargets } from './support/layout/tap-targets.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';
import { BriefingDriver } from './support/live/briefings/briefing-driver.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';
let briefing: BriefingDriver;

/** The Agents page's sessions, and the two that wait on an answer once the stub opens its `asks` items. */
class Sessions {
  static session(name: string): ReturnType<Page['locator']> {
    return page.locator('li.session', { hasText: name });
  }

  static summary(): ReturnType<Page['locator']> {
    return page.locator('.title-line .summary');
  }

  static answer(name: string): ReturnType<Page['locator']> {
    return Sessions.session(name).getByRole('button', { name: /^Answer/u });
  }

  static bubble(): ReturnType<Page['getByRole']> {
    return page.getByRole('button', { name: /^Needs you, \d+ waiting$/u });
  }

  static dialog(): ReturnType<Page['getByRole']> {
    return page.getByRole('dialog', { name: 'Questions' });
  }

  static async begin(): Promise<void> {
    await page.request.post(
      `${missionControl}/api/agents/__stub/scenario?name=empty`,
    );
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/scenario?name=asks`,
    );
    await page.goto('/agents');
    await briefing.listening();
  }

  static async resolve(item: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/resolve?item=${item}`,
    );
  }

  static async reopen(item: string): Promise<void> {
    await page.request.post(
      `${missionControl}/api/needs-you/__stub/open?item=${item}`,
    );
  }

  static async expectHomeLinksClearOfBubble(props: {
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    await page.goto('/');
    const rows = page
      .getByRole('region', { name: 'Needs you', exact: true })
      .locator('li.item');
    await expect(rows.first()).toBeVisible();
    for (const link of await rows.locator('a.session-link').all()) {
      await TapTargets.expectClearOfFloating(link, Sessions.bubble());
    }
    await ScreenShot.attach({ page, ...props });
    await page.goto('/agents');
    await briefing.listening();
  }

  static async overflow(): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  static async paint(): Promise<{
    pill: string;
    warn: string;
    buttonHeight: number;
    touchTarget: number;
  }> {
    return page.evaluate(() => {
      const resolve = (property: 'color' | 'minHeight', value: string) => {
        const probe = document.createElement('span');
        probe.style[property] = value;
        document.body.append(probe);
        const resolved = getComputedStyle(probe)[property];
        probe.remove();
        return resolved;
      };
      const pill = document.querySelector(
        'li.session[data-waiting="true"] .pill',
      );
      const answer = document.querySelector('li.session .answer');
      return {
        pill: getComputedStyle(pill ?? document.body).color,
        warn: resolve('color', 'var(--warn)'),
        buttonHeight: answer?.getBoundingClientRect().height ?? 0,
        touchTarget: Number.parseFloat(
          resolve('minHeight', 'var(--touch-target)'),
        ),
      };
    });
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

test('a session waiting on a question is marked with the question and an Answer button', async () => {
  await Sessions.begin();

  const otter = Sessions.session('otter');
  await expect(otter).toHaveAttribute('data-waiting', 'true');
  await expect(otter.locator('.pill')).toHaveText(['Waiting on you']);
  await expect(otter).toContainText(
    'Asks: Which layout should the Benches page use for sessions?',
  );
  await expect(otter).toContainText(/2 questions · asked \d+m ago/u);
  await expect(Sessions.answer('otter')).toBeVisible();
  await expect(Sessions.summary()).toContainText('2 waiting on you');
  await expect(Sessions.summary().locator('.waiting')).toHaveCSS(
    'font-weight',
    '600',
  );
});

test('a working orchestrator keeps its working line under the question', async () => {
  await expect(Sessions.session('heron')).toContainText('Still working');
  await expect(Sessions.session('heron')).toContainText(
    'Asks: Call it .github/merge-policy.yml?',
  );
});

test('Answer opens the questions on that ask and closing returns to the page', async () => {
  await Sessions.answer('heron').click();

  await expect(Sessions.dialog()).toBeVisible();
  await expect(Sessions.dialog().locator('[aria-live="polite"]')).toHaveText(
    '2 of 2',
  );
  await expect(Sessions.dialog()).toContainText(
    'Call it .github/merge-policy.yml?',
  );
  await page.keyboard.press('Escape');
  await expect(Sessions.dialog()).toBeHidden();
  await expect(page).toHaveURL(/\/agents$/u);
  await expect(Sessions.session('heron')).toHaveAttribute(
    'data-waiting',
    'true',
  );
});

test('the marker and button leave a session whose question closed, without a reload', async () => {
  await Sessions.resolve('ask-layout');

  const otter = Sessions.session('otter');
  await expect(otter).not.toHaveAttribute('data-waiting', 'true');
  await expect(Sessions.answer('otter')).toHaveCount(0);
  await expect(otter).not.toContainText('Waiting on you');
  await expect(Sessions.summary()).toContainText('1 waiting on you');
  await expect(Sessions.session('heron')).toHaveAttribute(
    'data-waiting',
    'true',
  );

  await Sessions.reopen('ask-layout');

  await expect(otter).toHaveAttribute('data-waiting', 'true');
});

for (const theme of ['disciplined', 'characters'] as const) {
  for (const mode of ['light', 'dark'] as const) {
    for (const viewport of [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'phone', width: 390, height: 844 },
    ] as const) {
      test(`${theme} ${mode} ${viewport.name}: the waiting row uses the warn colour and a full-size Answer button`, async ({}, testInfo) => {
        await page.request.post(
          `${missionControl}/api/auth/appearance/update`,
          {
            data: { theme, mode },
          },
        );
        await page.setViewportSize(viewport);
        await page.goto('/agents');
        await briefing.listening();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
        await expect(Sessions.answer('otter')).toBeVisible();

        const paint = await Sessions.paint();

        expect(paint.pill).toBe(paint.warn);
        expect(paint.buttonHeight).toBeGreaterThanOrEqual(paint.touchTarget);
        expect(await Sessions.overflow()).toBeLessThanOrEqual(0);

        if (viewport.name === 'phone') {
          await TapTargets.expectClearOfFloating(
            Sessions.answer('otter'),
            Sessions.bubble(),
          );
          await ScreenShot.attach({
            page,
            name: `agents-${theme}-${mode}-phone`,
            testInfo,
          });
          await Sessions.expectHomeLinksClearOfBubble({
            name: `home-${theme}-${mode}-phone`,
            testInfo,
          });
        }
      });
    }
  }
}
