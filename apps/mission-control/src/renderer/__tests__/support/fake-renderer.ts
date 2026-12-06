import { z } from 'zod';

import {
  type RenderJob,
  type RenderResult,
  renderClaimResponseSchema,
} from '#src/renderer/contracts/render-job.ts';
import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const fakeRendererPropsSchema = z.object({
  app: z.custom<ZodFastifyInstance>(),
  authorization: z.string().min(1),
});

/** A response from the renderer routes. */
export interface RendererResponse {
  statusCode: number;
  body: unknown;
}

/** A renderer that never opens a browser: it takes jobs and answers them as a test says, over the same routes the real renderer calls. */
export class FakeRenderer {
  private readonly app: ZodFastifyInstance;
  private readonly authorization: string;

  constructor(props: z.input<typeof fakeRendererPropsSchema>) {
    const parsed = fakeRendererPropsSchema.parse(props);
    this.app = parsed.app;
    this.authorization = parsed.authorization;
  }

  /** Claims the next job, or null while none is waiting. */
  async claim(): Promise<RenderJob | null> {
    const response = await this.claimResponse(this.authorization);
    return renderClaimResponseSchema.parse(response.body).job;
  }

  /** The raw answer to a claim made with `authorization`, which defaults to the renderer's own key. */
  async claimResponse(
    authorization = this.authorization,
  ): Promise<RendererResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: '/api/renderer/jobs/claim',
      headers: { authorization },
    });
    return { statusCode: response.statusCode, body: response.json() };
  }

  /** Posts `result` for the job `id`. */
  async report(props: {
    id: string;
    result: RenderResult;
    authorization?: string;
  }): Promise<RendererResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/renderer/jobs/${props.id}/result`,
      headers: { authorization: props.authorization ?? this.authorization },
      payload: props.result,
    });
    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
    };
  }

  /** Claims and answers every job waiting with what `answer` makes of it, and answers how many there were. */
  async drain(
    answer: (job: RenderJob) => RenderResult = () => FakeRenderer.FITS,
  ): Promise<number> {
    let answered = 0;
    for (let job = await this.claim(); job !== null; job = await this.claim()) {
      await this.report({ id: job.id, result: answer(job) });
      answered += 1;
    }
    return answered;
  }

  /** A 1x1 PNG, which is all the queue asks of a thumbnail. */
  static readonly PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  /** An answer that drew the page and found no overflow. */
  static readonly FITS: RenderResult = {
    outcome: 'rendered',
    overflowPx: 0,
    png: FakeRenderer.PNG,
  };

  /** A renderer with a service account of its own, which the signed-in `cookie` makes with the `artifact:render` scope alone. */
  static async registered(props: {
    accounts: ServiceAccountHarness;
    cookie: string;
    app: ZodFastifyInstance;
  }): Promise<FakeRenderer> {
    const created = await props.accounts.createAccount({
      cookie: props.cookie,
      account: {
        kind: 'agent',
        name: 'Artifact renderer',
        agentName: 'artifact-renderer',
        description: 'Draws artifacts',
        scopes: ['artifact:render'],
      },
    });
    return new FakeRenderer({
      app: props.app,
      authorization: `Bearer ${created.apiKey.secret}`,
    });
  }
}
