import { expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const versionId = 'a0000000-0000-4000-8000-000000000001';

test.describe.configure({ mode: 'serial' });

let page: Page;
let webOrigin = '';

/** The artifact preview page, whose frame loads from the stub origin on another port. */
class Preview {
  static frame(): ReturnType<Page['frameLocator']> {
    return page.frameLocator('iframe[title="Artifact a"]');
  }

  static proposals(): ReturnType<Page['getByRole']> {
    return page
      .getByRole('list', { name: 'Proposed by the artifact' })
      .getByRole('listitem');
  }

  static async open(): Promise<void> {
    await page.goto(`/artifacts/${versionId}/a`);
    await expect(Preview.frame().getByRole('heading')).toHaveText(
      'Stub artifact',
    );
  }

  static async nonce(): Promise<string> {
    return page.evaluate(
      () =>
        new URL(
          document.querySelector('iframe')?.getAttribute('src') ?? '',
        ).searchParams.get('nonce') ?? '',
    );
  }
}

test.beforeAll(async ({ browser, baseURL }, testInfo) => {
  const { missionControlUrl: missionControl } = projectSettingsSchema.parse(
    testInfo.project.metadata,
  );
  webOrigin = baseURL ?? '';
  const context = await browser.newContext({ baseURL: webOrigin });
  page = await context.newPage();
  await page.request.post(`${missionControl}/api/auth/__stub/reset`);
  await page.request.post(`${missionControl}/api/auth/__stub/sign-in`);
  await context.addCookies([
    { name: 'dash_probe', value: 'top-secret-cookie', url: webOrigin },
  ]);
});

test('the frame is sandboxed to scripts alone, loads from another origin and sends no referrer', async () => {
  await Preview.open();

  const iframe = page.locator('iframe[title="Artifact a"]');
  const source = new URL((await iframe.getAttribute('src')) ?? '');
  await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
  expect(source.origin).not.toBe(webOrigin);
  expect(source.pathname).toBe(`/v/${versionId}/a`);
  expect(source.searchParams.get('width')).toBe('420');
});

test('script in the frame can’t read Dash’s cookies and can’t fetch', async () => {
  await Preview.open();

  const probe = Preview.frame().locator('#probe');
  await expect(probe).toContainText('"fetch":"blocked"');
  await expect(probe).toContainText('"cookie":"SecurityError"');
  await expect(probe).not.toContainText('top-secret-cookie');
});

test('the frame starts in Dash’s theme and mode', async () => {
  await Preview.open();

  const dash = await page.evaluate(() => ({
    theme: document.documentElement.dataset['theme'],
    mode: document.documentElement.dataset['mode'],
  }));
  const frame = Preview.frame().locator('html');
  await expect(frame).toHaveAttribute('data-theme', dash.theme ?? '');
  await expect(frame).toHaveAttribute('data-mode', dash.mode ?? '');
});

test('the frame’s height follows what it reports', async () => {
  await Preview.open();

  await expect(page.locator('iframe[title="Artifact a"]')).toHaveCSS(
    'height',
    '300px',
  );
});

test('a choice the frame proposes is listed, and nothing else the frame or another window sends is', async () => {
  await Preview.open();
  await expect(Preview.proposals()).toHaveText([
    'Nothing yet. Nothing is sent until you send it.',
  ]);

  await Preview.frame().getByRole('button', { name: 'Choose B' }).click();
  await expect(Preview.proposals()).toHaveText(['Choose Option B']);

  await Preview.frame().getByRole('button', { name: 'Forge' }).click();
  const nonce = await Preview.nonce();
  await page.evaluate((frameNonce) => {
    const forged = {
      source: 'dash-artifact',
      nonce: frameNonce,
      type: 'select',
      optionLabel: 'From the page itself',
    };
    window.postMessage(forged, '*');
    const other = document.createElement('iframe');
    other.srcdoc = `<script>parent.postMessage(${JSON.stringify({ ...forged, optionLabel: 'From another frame' })}, '*')</script><body>posted</body>`;
    document.body.append(other);
  }, nonce);
  await expect(page.frameLocator('iframe[srcdoc]').locator('body')).toHaveText(
    'posted',
  );
  await Preview.frame().getByRole('button', { name: 'Choose B' }).click();

  await expect(Preview.proposals()).toHaveText([
    'Choose Option B',
    'Choose Option B',
  ]);
});
