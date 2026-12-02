import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { StubMentions, type StubMention } from './stub-mentions.ts';

const overrideSchema = z.object({ decision: z.enum(['show', 'hide']) });
const dismissalSchema = z.object({
  provider: z.string(),
  externalId: z.string(),
});
const overridePath = /^\/mentions\/([^/]+)\/override$/u;

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /mentions/filtered`, `PUT /mentions/:id/override`, `POST
 * /mentions/dismiss` and `GET /mentions/classification` for `MissionControlStub`, for the e2e tests' one person, in
 * memory. Three judged mentions start out, one the classifier shows and two it hides.
 * `POST /mentions/__stub/budget-used` spends the month's mention budget and
 * `POST /mentions/__stub/unconfigured` takes the OpenAI key away.
 */
export class MentionsStub {
  private mentions: StubMention[] = StubMentions.initial();
  private budgetUsed = false;
  private configured = true;
  private readonly dismissed: (props: {
    provider: string;
    externalId: string;
  }) => void;

  /** `dismissed` is told which mention was hidden by a dismissal, so the Needs you stub can close its item as Mission Control does. */
  constructor(props: {
    dismissed: (props: { provider: string; externalId: string }) => void;
  }) {
    this.dismissed = props.dismissed;
  }

  reset(): void {
    this.mentions = StubMentions.initial();
    this.budgetUsed = false;
    this.configured = true;
  }

  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of props.request) {
      chunks.push(Buffer.from(chunk));
    }
    const reply = this.route({
      method: props.request.method ?? 'GET',
      pathname: props.url.pathname,
      body: Buffer.concat(chunks).toString('utf8'),
      signedIn: props.signedIn,
    });
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): StubJson {
    if (props.pathname.endsWith('/__stub/budget-used')) {
      this.budgetUsed = true;
      return { status: 200, body: {} };
    }
    if (props.pathname.endsWith('/__stub/unconfigured')) {
      this.configured = false;
      return { status: 200, body: {} };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.pathname === '/mentions/classification') {
      return { status: 200, body: this.report() };
    }
    if (props.pathname === '/mentions/filtered') {
      return {
        status: 200,
        body: {
          threshold: 0.7,
          mentions: this.mentions.map((mention) => this.shownAs(mention)),
        },
      };
    }
    if (props.pathname === '/mentions/dismiss' && props.method === 'POST') {
      return this.dismisses(props.body);
    }
    const overriding = overridePath.exec(props.pathname);
    if (overriding !== null && props.method === 'PUT') {
      return this.overrides(overriding[1] ?? '', props.body);
    }
    return { status: 404, body: { code: 'NOT_FOUND' } };
  }

  private dismisses(body: string): StubJson {
    const key = dismissalSchema.safeParse(JSON.parse(body || '{}'));
    if (!key.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    const mention = this.mentions.find(
      (held) =>
        held.provider === key.data.provider &&
        held.externalId === key.data.externalId,
    );
    if (mention === undefined) {
      return { status: 404, body: { code: 'MENTION_NOT_FOUND' } };
    }
    mention.override = 'hide';
    this.dismissed(key.data);
    return { status: 200, body: this.shownAs(mention) };
  }

  private overrides(id: string, body: string): StubJson {
    const mention = this.mentions.find((held) => held.id === id);
    const choice = overrideSchema.safeParse(JSON.parse(body || '{}'));
    if (mention === undefined) {
      return { status: 404, body: { code: 'MENTION_NOT_FOUND' } };
    }
    if (!choice.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    mention.override = choice.data.decision;
    return { status: 200, body: this.shownAs(mention) };
  }

  private shownAs(mention: StubMention) {
    const { classifierShows, externalId: _externalId, ...rest } = mention;
    return {
      ...rest,
      shown:
        mention.override === null
          ? classifierShows
          : mention.override === 'show',
    };
  }

  private report() {
    const reached = this.configured && this.budgetUsed;
    return {
      configured: this.configured,
      budget: {
        month: '2026-11',
        spentUsd: reached ? 4.9997 : 0.42,
        capUsd: this.configured ? 5 : 0,
        reached,
      },
      stoppedBecause: this.stoppedBecause(reached),
    };
  }

  private stoppedBecause(reached: boolean): string | null {
    if (!this.configured) return 'not_configured';
    return reached ? 'monthly_budget_used' : null;
  }

  static serves(pathname: string): boolean {
    return pathname.startsWith('/mentions/');
  }
}
