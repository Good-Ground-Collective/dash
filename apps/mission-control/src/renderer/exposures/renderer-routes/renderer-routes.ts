import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  renderClaimResponseSchema,
  renderParamsSchema,
  renderResultBodyLimitBytes,
  renderResultSchema,
  type RenderClaimResponse,
} from '#src/renderer/contracts/render-job.ts';
import type { ArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/artifact-render-jobs.ts';

const rendererRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  jobs: z.custom<ArtifactRenderJobs>(),
});

/**
 * The renderer's two routes, for its own key with `artifact:render`. `POST /api/renderer/jobs/claim` hands it the oldest render waiting, with the variant's bytes in base64 and the width, or `{ job: null }` when none is. A job it does not finish within two minutes can be claimed again. `POST /api/renderer/jobs/:id/result` takes what it made of the job, where `:id` is the id of the claim that took it, and answers 404 for a claim that is no longer the current one, whose result changes nothing: the page's overflow and a PNG, or why the page could not be drawn, which gives the job another try until the third attempt. It is a system reader that reads across workspaces, since one renderer draws for every workspace.
 */
export class RendererRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly jobs: ArtifactRenderJobs;

  constructor(props: z.input<typeof rendererRoutesPropsSchema>) {
    const parsed = rendererRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.jobs = parsed.jobs;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/renderer/jobs/claim',
      {
        config: RouteWrites.machine(
          'The artifact renderer service takes render jobs with an artifact:render API key.',
        ),
        onRequest: this.authentication.requireForAnyAccount('artifact:render'),
        schema: { response: { 200: renderClaimResponseSchema } },
      },
      async (): Promise<RenderClaimResponse> => ({
        job: await this.jobs.claim(),
      }),
    );

    app.post(
      '/api/renderer/jobs/:id/result',
      {
        config: RouteWrites.machine(
          'The artifact renderer service reports what it drew with an artifact:render API key.',
        ),
        bodyLimit: renderResultBodyLimitBytes,
        onRequest: this.authentication.requireForAnyAccount('artifact:render'),
        schema: {
          params: renderParamsSchema,
          body: renderResultSchema,
        },
      },
      async (request, reply) => {
        await this.jobs.report({
          id: request.params.id,
          result: request.body,
        });
        return reply.code(204).send();
      },
    );
  }
}
