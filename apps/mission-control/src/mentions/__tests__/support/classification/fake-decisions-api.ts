import OpenAI from 'openai';

/** A response in the shape OpenAI documents for `POST /v1/decisions` (developers.openai.com/api/docs/guides/decisions, read 2026-12-01), with invented content. Pinned here so a change in what the classifier reads or sends shows up as a failing test, since no test calls OpenAI. */
export const recordedDecision = {
  id: 'dec_recorded_example',
  object: 'decision',
  model: 'gpt-6-luna',
  answers: [
    { type: 'predicate', name: 'actionable', probability: 0.93 },
    {
      type: 'score',
      name: 'urgency',
      score: 2.6,
      confidence: 0.71,
      probabilities: [
        { value: 0, label: '1', probability: 0.02 },
        { value: 1, label: '2', probability: 0.08 },
        { value: 2, label: '3', probability: 0.3 },
        { value: 3, label: '4', probability: 0.5 },
        { value: 4, label: '5', probability: 0.1 },
      ],
    },
  ],
  usage: {
    input_tokens: 1200,
    output_tokens: 0,
    total_tokens: 1200,
    input_tokens_details: { cached_tokens: 200, cache_write_tokens: 0 },
    output_tokens_details: { reasoning_tokens: 0 },
  },
} as const;

/** An answer as the fake sends it, with the fields a test may leave out or get wrong. */
export interface FakeDecisionAnswer {
  readonly type: string;
  readonly name: string;
  readonly probability?: number;
  readonly score?: number;
}

/** A response body as the fake sends it, with the fields a test may leave out or get wrong. */
export interface FakeDecisionResponse {
  readonly model?: string;
  readonly answers?: readonly FakeDecisionAnswer[];
  readonly usage?: {
    readonly input_tokens: number;
    readonly output_tokens: number;
    readonly total_tokens: number;
  };
  readonly unexpected?: boolean;
}

/** What one call to the fake reached it with. */
export interface FakeDecisionsRequest {
  url: string;
  method: string | undefined;
  authorization: string | null;
  contentType: string | null;
  body: unknown;
}

type FakeReply = (
  signal: AbortSignal | null | undefined,
) => Response | Promise<Response>;

/** Stands in for api.openai.com behind the SDK's injected `fetch`. Replies are queued in order; an unqueued call fails the test. */
export class FakeDecisionsApi {
  readonly requests: FakeDecisionsRequest[] = [];
  private readonly replies: FakeReply[] = [];

  readonly fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const headers = new Headers(init?.headers);
    this.requests.push({
      url: input instanceof Request ? input.url : `${input}`,
      method: init?.method,
      authorization: headers.get('authorization'),
      contentType: headers.get('content-type'),
      body: JSON.parse(`${init?.body}`),
    });
    const reply = this.replies.shift();
    if (reply === undefined) throw new Error('No reply queued for the call');
    return reply(init?.signal);
  };

  client(): OpenAI {
    return new OpenAI({
      apiKey: 'test-key',
      fetch: this.fetch,
      maxRetries: 0,
    });
  }

  replyWith(body: FakeDecisionResponse): this {
    return this.reply(() => Response.json(body));
  }

  replyWithStatus(status: number): this {
    return this.reply(() =>
      Response.json({ error: { message: 'No' } }, { status }),
    );
  }

  replyNever(): this {
    return this.reply(
      (signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
  }

  private reply(reply: FakeReply): this {
    this.replies.push(reply);
    return this;
  }
}
