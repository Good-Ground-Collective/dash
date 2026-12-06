import type { ConsoleMessage, Page } from '@playwright/test';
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

  /** Listens on the parent page and turns picker mode on in the frame titled `title`. */
  async start(title: string): Promise<void> {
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
}
