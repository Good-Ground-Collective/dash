import { expect, type Page } from '@playwright/test';
import { z } from 'zod';

const receivedSchema = z.object({
  chatReads: z.number(),
  commandReads: z.number(),
  posted: z.array(z.record(z.string(), z.unknown())),
});

export const chatOptionsDriverPropsSchema = z.object({
  page: z.custom<Page>(
    (value) => value instanceof Object && 'request' in value,
  ),
  missionControl: z.url(),
});

export type ChatOptionsDriverProps = z.input<
  typeof chatOptionsDriverPropsSchema
>;

/** The stub chat's controls over its model, effort and commands, and what it was asked for. */
export class ChatOptionsDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: ChatOptionsDriverProps) {
    const valid = chatOptionsDriverPropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.missionControl;
  }

  async signIn(): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/reset`,
    );
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/sign-in`,
    );
  }

  async control(path: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/tasks/__stub/chat/${path}`,
    );
  }

  async received(): Promise<z.infer<typeof receivedSchema>> {
    const response = await this.page.request.get(
      `${this.missionControl}/api/tasks/__stub/chat/received`,
    );
    return receivedSchema.parse(await response.json());
  }

  async commandReads(): Promise<number> {
    return (await this.received()).commandReads;
  }

  async chatReads(): Promise<number> {
    return (await this.received()).chatReads;
  }

  /** The chat reads so far, once half a second passes without another. */
  async settledChatReads(): Promise<number> {
    let last = -1;
    await expect
      .poll(
        async () => {
          const before = last;
          last = await this.chatReads();
          return last === before;
        },
        { intervals: [500] },
      )
      .toBe(true);
    return last;
  }
}
