import { type ConsoleMessage, expect, type Page, test } from '@playwright/test';
import { z } from 'zod';

const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
const heightMessageSchema = z.object({
  type: z.literal('height'),
  height: z.number(),
});
const pickedMessageSchema = z.object({
  source: z.literal('dash-artifact'),
  type: z.literal('picked'),
  anchor: z.object({
    selector: z.string(),
    textSnippet: z.string(),
    box: z.object({
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
    }),
    viewportWidth: z.number().positive(),
  }),
});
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

test('turning the picker on lets a click in the cross-origin frame select an element and report its anchor', async () => {
  const anchors: { selector: string; textSnippet: string }[] = [];
  const onConsole = (entry: ConsoleMessage): void => {
    const text = entry.text();
    if (text.startsWith('dash-picked ')) {
      const message = pickedMessageSchema.safeParse(
        JSON.parse(text.slice('dash-picked '.length)),
      );
      if (message.success) {
        anchors.push({
          selector: message.data.anchor.selector,
          textSnippet: message.data.anchor.textSnippet,
        });
      }
    }
  };
  page.on('console', onConsole);
  await Preview.open();
  await page.evaluate(() => {
    addEventListener('message', (event) => {
      console.log(`dash-picked ${JSON.stringify(event.data)}`);
    });
    document
      .querySelector('iframe')
      ?.contentWindow?.postMessage({ type: 'picker', on: true }, '*');
  });

  await Preview.frame().getByRole('button', { name: 'Choose B' }).click();

  await expect
    .poll(() => anchors)
    .toEqual([{ selector: '#choose', textSnippet: 'Choose B' }]);
  await expect(Preview.proposals()).toHaveText([
    'Nothing yet. Nothing is sent until you send it.',
  ]);
  page.off('console', onConsole);
});

test('a page as tall as its viewport settles at a bounded height instead of growing', async () => {
  const heights: number[] = [];
  const onConsole = (entry: ConsoleMessage): void => {
    const text = entry.text();
    if (text.startsWith('dash-message ')) {
      const message = heightMessageSchema.safeParse(
        JSON.parse(text.slice('dash-message '.length)),
      );
      if (message.success) {
        heights.push(message.data.height);
      }
    }
  };
  page.on('console', onConsole);
  await page.addInitScript(() => {
    addEventListener('message', (event) => {
      console.log(`dash-message ${JSON.stringify(event.data)}`);
    });
  });
  await page.goto(`/artifacts/${versionId}/viewport-tall`);
  const iframe = page.locator('iframe[title="Artifact viewport-tall"]');
  await expect(
    page
      .frameLocator('iframe[title="Artifact viewport-tall"]')
      .getByRole('heading'),
  ).toHaveText('Viewport-tall artifact');
  await expect.poll(() => heights.length).toBeGreaterThan(0);

  const samples: number[] = [];
  for (let index = 0; index < 6; index += 1) {
    await page.waitForTimeout(250);
    samples.push((await iframe.boundingBox())?.height ?? Number.NaN);
  }

  expect(Math.max(...samples)).toBeLessThan(2000);
  expect(new Set(samples.slice(-3)).size).toBe(1);
  expect(Math.max(...heights)).toBeLessThanOrEqual(20000);
  page.off('console', onConsole);
});

/** A Markdown or Mermaid variant the origin writes a document for, shown in the preview page's frame. */
class OriginDocument {
  static frame(key: string): ReturnType<Page['frameLocator']> {
    return page.frameLocator(`iframe[title="Artifact ${key}"]`);
  }

  static async open(key: string): Promise<void> {
    await page.goto(`/artifacts/${versionId}/${key}`);
    await expect(
      OriginDocument.frame(key).locator('main.dash-prose'),
    ).toBeVisible();
  }

  static async changeTheme(props: {
    key: string;
    theme: string;
    mode: string;
  }): Promise<void> {
    await page.evaluate(({ key, theme, mode }) => {
      const frame = document.querySelector<HTMLIFrameElement>(
        `iframe[title="Artifact ${key}"]`,
      );
      frame?.contentWindow?.postMessage({ type: 'theme', theme, mode }, '*');
    }, props);
  }
}

test('a Markdown variant is a document in Dash’s look, and the markup in it stays text', async () => {
  await OriginDocument.open('notes');

  const notes = OriginDocument.frame('notes');
  await expect(
    notes.getByRole('heading', { name: 'Quarterly plan' }),
  ).toBeVisible();
  await expect(notes.getByRole('table')).toBeVisible();
  await expect(notes.getByRole('checkbox')).toHaveCount(2);
  await expect(notes.locator('body')).toContainText(
    '<script>window.owned = true</script>',
  );
  await expect(notes.locator('body')).toContainText(
    '[bad link](javascript:window.owned=true)',
  );
  await expect(notes.locator('main img')).toHaveCount(0);
  await expect(notes.locator('main script')).toHaveCount(0);
  expect(await notes.locator('body').evaluate(() => 'owned' in window)).toBe(
    false,
  );
  await expect(notes.getByRole('link', { name: 'docs' })).toHaveAttribute(
    'rel',
    'noreferrer',
  );
});

test('a Mermaid variant and a Mermaid fence in Markdown are drawn as diagrams', async () => {
  await OriginDocument.open('diagram');
  await expect(OriginDocument.frame('diagram').locator('svg')).toHaveCount(1);
  await expect(OriginDocument.frame('diagram').locator('svg')).toContainText(
    'Propose a choice',
  );

  await OriginDocument.open('notes');
  await expect(OriginDocument.frame('notes').locator('svg')).toHaveCount(1);
  await expect(OriginDocument.frame('notes').locator('svg')).toContainText(
    'Publish',
  );
});

test('a diagram is drawn again when the theme and mode change', async () => {
  await OriginDocument.open('diagram');
  const svg = OriginDocument.frame('diagram').locator('svg');
  await expect(svg).toHaveCount(1);
  const before = await svg.evaluate((element) => element.outerHTML);

  await OriginDocument.changeTheme({
    key: 'diagram',
    theme: 'characters',
    mode: 'dark',
  });

  await expect
    .poll(() => svg.evaluate((element) => element.outerHTML))
    .not.toBe(before);
  await expect(svg).toHaveCount(1);
});

test('at the compact width only a wide code block, table or diagram scrolls', async () => {
  await OriginDocument.open('notes');
  const notes = OriginDocument.frame('notes');
  await expect(notes.locator('svg')).toHaveCount(1);

  const overflow = await notes.locator('html').evaluate((root) => {
    const measure = (selector: string) => {
      const element = document.querySelector(selector);
      return {
        content: element?.scrollWidth ?? 0,
        box: element?.clientWidth ?? 0,
      };
    };
    return {
      page: root.scrollWidth - root.clientWidth,
      code: measure('pre'),
      diagram: measure('figure'),
    };
  });

  expect(overflow.page).toBeLessThanOrEqual(0);
  expect(overflow.code.content).toBeGreaterThan(overflow.code.box);
  expect(overflow.diagram.content).toBeGreaterThan(overflow.diagram.box);
});

test('a rendered heading has an id the picker can anchor to, and repeated headings do not share one', async () => {
  await OriginDocument.open('notes');
  const notes = OriginDocument.frame('notes');

  const ids = await notes
    .locator('h1, h2')
    .evaluateAll((headings) => headings.map((heading) => heading.id));

  expect(ids).toEqual(['quarterly-plan', 'risks', 'flow', 'risks-1']);
  for (const id of ids) {
    await expect(notes.locator(`#${id}`)).toHaveCount(1);
  }
});
