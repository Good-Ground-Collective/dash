import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  HttpTaskChat,
  transcriptPagesMax,
} from '#lib/api/tasks/http-task-chat.ts';
import {
  ChatSamples,
  taskId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';

const pagedPropsSchema = z.object({
  pageAt: z.custom<
    (page: number) => { entries: unknown[]; nextAfterSeq: number | null }
  >((value) => value instanceof Function),
});

/** An `HttpTaskChat` over a fetch that records each address and answers the next page from `pageAt`. */
class Paged {
  readonly asked: string[] = [];
  readonly client: HttpTaskChat;

  constructor(props: z.input<typeof pagedPropsSchema>) {
    const { pageAt } = pagedPropsSchema.parse(props);
    this.client = new HttpTaskChat({
      baseUrl: 'https://api.example.test',
      fetch: async (input) => {
        this.asked.push(String(input));
        return Response.json(pageAt(this.asked.length - 1));
      },
    });
  }
}

describe('HttpTaskChat.transcriptAfter', () => {
  it('follows nextAfterSeq page after page and returns every line in order', async () => {
    const pages = [
      {
        entries: [ChatSamples.entry(1), ChatSamples.entry(2)],
        nextAfterSeq: 2,
      },
      { entries: [ChatSamples.entry(3)], nextAfterSeq: null },
    ];
    const paged = new Paged({ pageAt: (page) => pages[page] ?? pages[1]! });

    const entries = await paged.client.transcriptAfter({ taskId, afterSeq: 0 });

    expect(
      paged.asked.map((url) => new URL(url).searchParams.get('afterSeq')),
    ).toEqual(['0', '2']);
    expect(entries.map(({ seq }) => seq)).toEqual([1, 2, 3]);
  });

  it('stops after the most pages a read follows when Mission Control never says it is done', async () => {
    const paged = new Paged({
      pageAt: (page) => ({
        entries: [ChatSamples.entry(page + 1)],
        nextAfterSeq: page + 1,
      }),
    });

    const entries = await paged.client.transcriptAfter({ taskId, afterSeq: 0 });

    expect(paged.asked).toHaveLength(transcriptPagesMax);
    expect(entries).toHaveLength(transcriptPagesMax);
  });
});
