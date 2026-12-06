import { z } from 'zod';

import {
  type RenderJob,
  type RenderResult,
  renderClaimResponseSchema,
} from '#src/rendering/contracts/render-job.ts';
import { MissionControlUnavailableError } from '#src/rendering/errors.ts';
import type { RenderJobs } from '#src/rendering/services/render-jobs/render-jobs.ts';

const missionControlRenderJobsPropsSchema = z.object({
  baseUrl: z.url(),
  apiKey: z.string().min(1),
});

/** Takes render jobs from Mission Control and reports back to it over HTTPS with the renderer's own key. Mission Control never calls the renderer. */
export class MissionControlRenderJobs implements RenderJobs {
  private readonly props: z.output<typeof missionControlRenderJobsPropsSchema>;

  constructor(props: z.input<typeof missionControlRenderJobsPropsSchema>) {
    this.props = missionControlRenderJobsPropsSchema.parse(props);
  }

  async claim(): Promise<RenderJob | null> {
    const response = await this.post({
      path: '/api/renderer/jobs/claim',
      operation: 'claim a render',
      body: {},
    });
    const answer: unknown = await response.json().catch(() => null);
    const parsed = renderClaimResponseSchema.safeParse(answer);
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        operation: 'claim a render (answered an unknown shape)',
        status: response.status,
        cause: parsed.error,
      });
    }
    return parsed.data.job;
  }

  async report(props: { id: string; result: RenderResult }): Promise<void> {
    const response = await this.post({
      path: `/api/renderer/jobs/${encodeURIComponent(props.id)}/result`,
      operation: 'report a render',
      body: props.result,
    });
    await response.body?.cancel();
  }

  private async post(props: {
    path: string;
    operation: string;
    body: unknown;
  }): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(
        `${this.props.baseUrl.replace(/\/+$/u, '')}${props.path}`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.props.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(props.body),
        },
      );
    } catch (cause) {
      throw new MissionControlUnavailableError({
        operation: props.operation,
        status: null,
        cause,
      });
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new MissionControlUnavailableError({
        operation: props.operation,
        status: response.status,
      });
    }
    return response;
  }
}
