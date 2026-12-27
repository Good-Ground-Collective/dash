import { type ConsoleMessage, expect, type Page } from '@playwright/test';
import { z } from 'zod';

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
/** Picker mode in a frame, driven from the parent page as Dash will drive it, with each anchor the frame picks. */
export class FramePicker {
  readonly anchors: { selector: string; textSnippet: string }[] = [];

  constructor(private readonly page: Page) {}

  /**
   * Listens on the parent page and turns picker mode on in the frame titled `title`, once Dash has
   * seen that frame load. Dash sends its own picker mode, off here, when the frame loads, which can
   * be after the frame's content is already visible, so turning it on any earlier can be undone.
   * Needs `watchLoads` on the page.
   */
  async start(title: string): Promise<void> {
    await expect(
      this.page.locator(`iframe[title="${title}"]`),
      `frame "${title}" has loaded`,
    ).toHaveAttribute('data-frame-loaded', 'true');
    this.page.on('console', this.onConsole);
    await this.page.evaluate((frameTitle) => {
      addEventListener('message', (event) => {
        console.log(`dash-picked ${JSON.stringify(event.data)}`);
      });
      document
        .querySelector<HTMLIFrameElement>(`iframe[title="${frameTitle}"]`)
        ?.contentWindow?.postMessage({ type: 'picker', on: true }, '*');
    }, title);
  }

  stop(): void {
    this.page.off('console', this.onConsole);
  }

  private readonly onConsole = (entry: ConsoleMessage): void => {
    const text = entry.text();
    if (!text.startsWith('dash-picked ')) {
      return;
    }
    const message = pickedMessageSchema.safeParse(
      JSON.parse(text.slice('dash-picked '.length)),
    );
    if (message.success) {
      this.anchors.push({
        selector: message.data.anchor.selector,
        textSnippet: message.data.anchor.textSnippet,
      });
    }
  };

  /** Marks each frame `page` sees load from its next navigation on, for `start` to wait for. */
  static async watchLoads(page: Page): Promise<void> {
    await page.addInitScript(() => {
      document.addEventListener(
        'load',
        (event) => {
          if (event.target instanceof HTMLIFrameElement) {
            event.target.dataset['frameLoaded'] = 'true';
          }
        },
        true,
      );
    });
  }
}
