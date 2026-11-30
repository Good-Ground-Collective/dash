import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

const choiceSchema = z.object({ enabled: z.boolean() });

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET` and `PUT /summaries/settings` for `MissionControlStub`, for the e2e
 * tests' one person, in memory. Summaries start off with a $5 budget and nothing spent.
 * `POST /summaries/__stub/budget-used` spends the month's budget, and
 * `POST /summaries/__stub/unconfigured` takes the OpenAI key away.
 */
export class SummariesStub {
  private enabled = false;
  private budgetUsed = false;
  private configured = true;

  reset(): void {
    this.enabled = false;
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
    if (props.method === 'PUT') {
      const choice = choiceSchema.safeParse(JSON.parse(props.body || '{}'));
      if (!choice.success) {
        return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
      }
      this.enabled = choice.data.enabled;
    }
    return { status: 200, body: this.settings() };
  }

  private settings() {
    const reached = this.configured && this.budgetUsed;
    return {
      configured: this.configured,
      enabled: this.enabled,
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
    if (!this.enabled) return null;
    if (!this.configured) return 'not_configured';
    return reached ? 'monthly_budget_used' : null;
  }

  static serves(pathname: string): boolean {
    return pathname.startsWith('/summaries/');
  }
}
