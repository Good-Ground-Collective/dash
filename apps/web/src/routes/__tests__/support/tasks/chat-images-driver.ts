import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';
import type { BriefingDriver } from '#support/live/briefings/briefing-driver.ts';
import { chatTaskId, chatThreadId } from '#support/tasks/stub-task-chat.ts';

const receivedSchema = z.object({
  sent: z.array(z.string()),
  sentImages: z.array(z.array(z.string())),
  uploaded: z.array(z.string()),
});

export const chatImagesDriverPropsSchema = z.object({
  page: z.custom<Page>((value) => value instanceof Object && 'goto' in value),
  missionControl: z.url().describe('The stub the chat is served by.'),
  briefing: z.custom<BriefingDriver>(
    (value) => value instanceof Object && 'listening' in value,
  ),
});

export type ChatImagesDriverProps = z.input<typeof chatImagesDriverPropsSchema>;

/** The chat's image controls as the person sees them, and the stub's control over what Mission Control says. */
export class ChatImagesDriver {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly briefing: BriefingDriver;

  constructor(props: ChatImagesDriverProps) {
    const valid = chatImagesDriverPropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.missionControl;
    this.briefing = valid.briefing;
  }

  /** Every stub as a signed-in person first finds it, with a few artifacts in the library, on a desktop window. */
  async signedInAtDesktop(): Promise<void> {
    await this.page.setViewportSize({ width: 1280, height: 900 });
    for (const path of [
      'auth/__stub/reset',
      'auth/__stub/sign-in',
      'artifacts/__stub/library?name=few',
    ]) {
      await this.page.request.post(`${this.missionControl}/api/${path}`);
    }
  }

  picker(): Locator {
    return this.page.locator('[data-part="chat-attach"] input[type="file"]');
  }

  previews(): Locator {
    return this.page.locator('[data-part="chat-preview"]');
  }

  refusal(): Locator {
    return this.page.locator('[data-part="chat-attach-refusal"]');
  }

  send(): Locator {
    return this.page.getByRole('button', { name: 'Send', exact: true });
  }

  /** Pastes a file into the message box, a PNG unless `type` says otherwise, with `text` beside it on the clipboard when given. Answers whether the box was left to paste the text itself. */
  async paste(props: {
    name: string;
    bytes: Buffer;
    text?: string;
    type?: string;
  }): Promise<boolean> {
    return this.page.getByLabel('Message').evaluate(
      (box, { name, bytes, text, type }) => {
        const data = new DataTransfer();
        if (text !== null) data.setData('text/plain', text);
        data.items.add(new File([new Uint8Array(bytes)], name, { type }));

        return box.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      {
        name: props.name,
        bytes: [...props.bytes],
        text: props.text ?? null,
        type: props.type ?? 'image/png',
      },
    );
  }

  async control(path: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/tasks/__stub/chat/${path}`,
    );
  }

  async open(start = 'start'): Promise<void> {
    await this.control(start);
    await this.page.goto(`/tasks/${chatThreadId}`);
    await this.briefing.listening();
  }

  /** The chat's agent has published artifacts, and a question shows its mockups. */
  async publishedArtifacts(): Promise<void> {
    await this.library({ asked: true });
    await this.page.request.post(
      `${this.missionControl}/api/needs-you/__stub/scenario?name=mockups`,
    );
  }

  async library(props: { asked: boolean; mockupsAt?: string }): Promise<void> {
    const placed =
      props.mockupsAt === undefined ? '' : `&mockupsAt=${props.mockupsAt}`;
    await this.page.request.post(
      `${this.missionControl}/api/artifacts/__stub/library?name=few&task=${chatTaskId}&asked=${props.asked ? '1' : '0'}${placed}`,
    );
  }

  async received(): Promise<z.infer<typeof receivedSchema>> {
    const response = await this.page.request.get(
      `${this.missionControl}/api/tasks/__stub/chat/received`,
    );
    return receivedSchema.parse(await response.json());
  }

  async overflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}
