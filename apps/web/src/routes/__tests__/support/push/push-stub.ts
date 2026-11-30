import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

const stubPublicKey =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

const subscriptionSchema = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

const removalSchema = z.object({ endpoint: z.url() });

export interface PushStubAnswer {
  status: number;
  body: object | null;
}

/** Mission Control's `/api/push` for the e2e tests' one person, in memory. `GET /api/push/__stub/subscriptions` lists the endpoints browsers registered. */
export class PushStub {
  private endpoints = new Set<string>();

  reset(): void {
    this.endpoints = new Set();
  }

  /** Answers a request under `/api/push`, whose `body` the caller has read. */
  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    body: string;
    signedIn: boolean;
  }): void {
    const answer = this.answer({
      method: props.request.method ?? 'GET',
      pathname: props.url.pathname,
      body: props.body,
      signedIn: props.signedIn,
    });
    props.response.writeHead(
      answer.status,
      answer.body === null ? {} : { 'content-type': 'application/json' },
    );
    props.response.end(
      answer.body === null ? undefined : JSON.stringify(answer.body),
    );
  }

  private answer(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): PushStubAnswer {
    if (props.pathname.endsWith('/__stub/subscriptions')) {
      return { status: 200, body: { endpoints: [...this.endpoints] } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.pathname.endsWith('/public-key')) {
      return { status: 200, body: { publicKey: stubPublicKey } };
    }
    if (props.method === 'POST') return this.register(props.body);
    if (props.method === 'DELETE') return this.unregister(props.body);
    return { status: 405, body: { code: 'METHOD_NOT_ALLOWED' } };
  }

  private register(body: string): PushStubAnswer {
    const subscription = subscriptionSchema.safeParse(JSON.parse(body || '{}'));
    if (!subscription.success) {
      return { status: 400, body: { code: 'PUSH_SUBSCRIPTION_REJECTED' } };
    }
    this.endpoints.add(subscription.data.endpoint);
    return { status: 204, body: null };
  }

  private unregister(body: string): PushStubAnswer {
    const removal = removalSchema.safeParse(JSON.parse(body || '{}'));
    if (!removal.success) {
      return { status: 400, body: { code: 'PUSH_SUBSCRIPTION_REJECTED' } };
    }
    this.endpoints.delete(removal.data.endpoint);
    return { status: 204, body: null };
  }
}
