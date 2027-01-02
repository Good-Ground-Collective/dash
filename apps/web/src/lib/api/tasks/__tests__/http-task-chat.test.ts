import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { z } from 'zod';
import {
  HttpTaskChat,
  transcriptPagesMax,
} from '#lib/api/tasks/http-task-chat.ts';
import {
  ChatSamples,
  taskId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { ChatCommands } from '#lib/tasks/chat/composer/__tests__/support/chat-commands.ts';

const pagedPropsSchema = z.object({
  pageAt: z.custom<
    (page: number) => { entries: unknown[]; nextAfterSeq: number | null }
  >((value) => value instanceof Function),
});

const recordedPropsSchema = z.object({
  body: z.custom<object>((value) => value instanceof Object),
  status: z.int().default(200),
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

/** An `HttpTaskChat` over a fetch that keeps each request and answers `body` with `status`. */
class Recorded {
  readonly asked: { url: string; body: unknown }[] = [];
  readonly client: HttpTaskChat;

  constructor(props: z.input<typeof recordedPropsSchema>) {
    const { body, status } = recordedPropsSchema.parse(props);
    this.client = new HttpTaskChat({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        const sent = z.string().safeParse(init?.body);
        this.asked.push({
          url: String(input),
          body: sent.success ? JSON.parse(sent.data) : null,
        });
        return Response.json(body, { status });
      },
    });
  }
}

describe('HttpTaskChat.send settings', () => {
  it.each([
    ['posts the change of model and effort', { model: null, effort: 'max' }],
    ['posts no settings without a change', undefined],
  ] as const)('%s', async (_title, settings) => {
    const recorded = new Recorded({ body: ChatSamples.entry(1, 'owner') });

    await recorded.client.send({
      taskId,
      text: 'Hello',
      ...(settings !== undefined && { settings }),
    });

    expect(recorded.asked[0]?.body).toStrictEqual({
      text: 'Hello',
      imageIds: [],
      sendNow: false,
      ...(settings !== undefined && { settings }),
    });
  });
});

describe('HttpTaskChat.commands', () => {
  it('reads the commands of the chat', async () => {
    const commands = [ChatCommands.of('compact', { aliases: ['c'] })];
    const recorded = new Recorded({ body: { commands } });

    expect(await recorded.client.commands({ taskId })).toEqual(commands);
    expect(recorded.asked[0]?.url).toBe(
      `https://api.example.test/api/tasks/${taskId}/commands`,
    );
  });

  it('rejects for a Mission Control that has no commands route', async () => {
    const recorded = new Recorded({
      body: { code: 'NOT_FOUND' },
      status: 404,
    });

    await expect(recorded.client.commands({ taskId })).rejects.toThrow(
      MissionControlError,
    );
  });
});

describe('HttpTaskChat.line', () => {
  it('asks for the one line after the one before it and returns it', async () => {
    const paged = new Paged({
      pageAt: () => ({ entries: [ChatSamples.entry(3)], nextAfterSeq: 3 }),
    });

    const line = await paged.client.line({ taskId, seq: 3 });

    expect(paged.asked).toEqual([
      `https://api.example.test/api/tasks/${taskId}/transcript?afterSeq=2&limit=1`,
    ]);
    expect(line).toEqual(ChatSamples.entry(3));
  });

  it.each([
    { held: 'no line', entries: [] },
    { held: 'a later line', entries: [ChatSamples.entry(4)] },
  ])('returns null when the page holds $held', async ({ entries }) => {
    const paged = new Paged({
      pageAt: () => ({ entries, nextAfterSeq: null }),
    });

    expect(await paged.client.line({ taskId, seq: 3 })).toBeNull();
  });
});

describe('HttpTaskChat.send', () => {
  it.each([
    { sendNow: true, posted: true },
    { sendNow: undefined, posted: false },
  ])('posts sendNow $posted when given $sendNow', async (given) => {
    const bodies: unknown[] = [];
    const client = new HttpTaskChat({
      baseUrl: 'https://api.example.test',
      fetch: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json(ChatSamples.entry(1, 'owner'));
      },
    });

    await client.send({
      taskId,
      text: 'Hello',
      ...(given.sendNow !== undefined && { sendNow: given.sendNow }),
    });

    expect(bodies).toEqual([
      { text: 'Hello', imageIds: [], sendNow: given.posted },
    ]);
  });
});

describe('HttpTaskChat.edit', () => {
  it.each([
    { sendNow: true, body: { text: 'Hello', sendNow: true } },
    { sendNow: undefined, body: { text: 'Hello' } },
  ])('patches the line with $body', async (given) => {
    const asked: unknown[] = [];
    const client = new HttpTaskChat({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        asked.push({
          url: String(input),
          method: init?.method,
          body: JSON.parse(String(init?.body)),
        });
        return Response.json(ChatSamples.entry(3, 'owner'));
      },
    });

    await client.edit({
      taskId,
      seq: 3,
      text: 'Hello',
      ...(given.sendNow !== undefined && { sendNow: given.sendNow }),
    });

    expect(asked).toEqual([
      {
        url: `https://api.example.test/api/tasks/${taskId}/messages/3`,
        method: 'PATCH',
        body: given.body,
      },
    ]);
  });
});

const helloSha256 =
  '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';

interface Asked {
  url: string;
  method: string | undefined;
  type: string | null;
  body: ArrayBuffer;
}

class Uploads {
  readonly asked: Asked[] = [];
  readonly client: HttpTaskChat;

  constructor(props: { answer: Response }) {
    this.client = new HttpTaskChat({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        this.asked.push({
          url: String(input),
          method: init?.method,
          type: new Headers(init?.headers).get('content-type'),
          body:
            init?.body instanceof ArrayBuffer ? init.body : new ArrayBuffer(0),
        });
        return props.answer.clone();
      },
    });
  }
}

describe('HttpTaskChat.imageUrl', () => {
  it('names the owner route for the image', () => {
    const uploads = new Uploads({ answer: Response.json({}) });

    expect(uploads.client.imageUrl({ taskId, imageId: helloSha256 })).toBe(
      `https://api.example.test/api/tasks/${taskId}/images/${helloSha256}`,
    );
  });
});

describe('HttpTaskChat.uploadImage', () => {
  it('puts the raw bytes under their sha256 and answers the id', async () => {
    const uploads = new Uploads({
      answer: Response.json({ id: helloSha256 }, { status: 201 }),
    });

    const id = await uploads.client.uploadImage({
      taskId,
      file: new Blob(['hello'], { type: 'image/png' }),
    });

    expect(id).toBe(helloSha256);
    const [asked] = uploads.asked;
    expect(asked?.method).toBe('PUT');
    expect(asked?.url).toBe(
      `https://api.example.test/api/tasks/${taskId}/images/${helloSha256}`,
    );
    expect(asked?.type).toBe('image/png');
    expect(new TextDecoder().decode(asked?.body)).toBe('hello');
  });

  it('rejects with Mission Control’s reason when it refuses the image', async () => {
    const uploads = new Uploads({
      answer: Response.json(
        { issue: 'too-large', message: 'The image is over 5 MiB.' },
        { status: 422 },
      ),
    });

    await expect(
      uploads.client.uploadImage({
        taskId,
        file: new Blob(['x'], { type: 'image/png' }),
      }),
    ).rejects.toThrow(MissionControlError);
  });
});
