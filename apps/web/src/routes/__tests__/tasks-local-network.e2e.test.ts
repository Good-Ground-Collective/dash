import { expect, type Locator, type Page, test } from '@playwright/test';
import { z } from 'zod';
import { desktop, phone, TapTargets } from './support/layout/tap-targets.ts';
import { ScreenShot } from './support/visual/screen-shot.ts';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });

test.describe.configure({ mode: 'serial' });

let page: Page;
let missionControl = '';

/** The Research box on Tasks, and the thread a question from it opens. */
class ResearchBox {
  static box(): Locator {
    return page.getByRole('region', { name: 'Research', exact: true });
  }

  static localNetwork(): Locator {
    return ResearchBox.box().getByRole('switch', { name: 'Local network' });
  }

  /** Opens Tasks and waits for hydration, before which typed text is lost and a click does nothing. */
  static async open(): Promise<void> {
    await page.goto('/tasks');
    await page.waitForLoadState('networkidle');
  }

  static async chooseChat(question: string): Promise<void> {
    await ResearchBox.open();
    await ResearchBox.box().getByLabel('Question').fill(question);
    await ResearchBox.box().getByRole('radio', { name: 'Chat' }).check();
  }

  static async startChat(): Promise<void> {
    await ResearchBox.box().getByRole('button', { name: 'Start chat' }).click();
    await expect(page).toHaveURL(/\/tasks\/[\w-]+$/u);
  }

  static fact(): Locator {
    return page.getByRole('article').locator('[data-part="task-network"]');
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  missionControl = projectSettingsSchema.parse(
    testInfo.project.metadata,
  ).missionControlUrl;
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  page = await context.newPage();
});

test.beforeEach(async () => {
  await page.setViewportSize(desktop);
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
});

test('the switch shows only for a chat, and is off', async () => {
  await ResearchBox.open();
  await expect(
    ResearchBox.box().getByRole('radio', { name: 'Research' }),
  ).toBeChecked();
  await expect(ResearchBox.localNetwork()).toHaveCount(0);

  await ResearchBox.box().getByRole('radio', { name: 'Chat' }).check();

  await expect(ResearchBox.localNetwork()).not.toBeChecked();
});

test('a chat started with the switch off says nothing of the network', async () => {
  await ResearchBox.chooseChat('Can you read the docs?');

  await ResearchBox.startChat();

  await expect(page.getByRole('article')).toContainText('Studio Mac');
  await expect(ResearchBox.fact()).toHaveCount(0);
});

test('a research question asked after switching a chat on sends no network', async () => {
  await ResearchBox.chooseChat('Which queue?');
  await ResearchBox.localNetwork().click();
  await ResearchBox.box().getByRole('radio', { name: 'Research' }).check();

  await ResearchBox.box()
    .getByRole('button', { name: 'Ask', exact: true })
    .click();

  await expect(page).toHaveURL(/\/tasks\/[\w-]+$/u);
  await expect(page.getByRole('article')).toContainText('Studio Mac');
  await expect(ResearchBox.fact()).toHaveCount(0);
});

for (const viewport of [
  { name: 'desktop', size: desktop },
  { name: 'phone', size: phone },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`a chat starts on the local network at ${viewport.name} width in ${scheme}`, async ({
      baseURL,
    }, testInfo) => {
      await page
        .context()
        .addCookies([{ name: 'dash-mode', value: scheme, url: baseURL ?? '' }]);
      await page.setViewportSize(viewport.size);
      await ResearchBox.chooseChat('Can you reach the registry?');
      await expect(page.locator('html')).toHaveAttribute('data-mode', scheme);
      const shot = async (state: string): Promise<void> => {
        await ScreenShot.attachWindow({
          page,
          name: `local-network-chat-${state}-${viewport.name}-${scheme}.png`,
          testInfo,
        });
      };

      await TapTargets.expectTallEnough(ResearchBox.localNetwork());
      await ResearchBox.localNetwork().click();
      await expect(ResearchBox.localNetwork()).toBeChecked();
      await ResearchBox.localNetwork().scrollIntoViewIfNeeded();
      await shot('box');
      await ResearchBox.startChat();

      await expect(ResearchBox.fact()).toContainText('Local network');
      await ResearchBox.fact().scrollIntoViewIfNeeded();
      await shot('task-page');
    });
  }
}
