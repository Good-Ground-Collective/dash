import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { ArtifactsModule } from '#src/artifacts/module.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';
import { ObjectThumbnailStore } from '#src/artifacts/services/thumbnail-store/object-thumbnail-store.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { RendererRoutes } from '#src/renderer/exposures/renderer-routes/renderer-routes.ts';
import type { ArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/artifact-render-jobs.ts';
import { StoredArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/stored-artifact-render-jobs.ts';
import { StoredArtifactRenderSettling } from '#src/renderer/services/artifact-render-settling/artifact-render-settling.ts';
import { DbosArtifactRenderWorkflows } from '#src/renderer/services/artifact-render-workflows/artifact-render-workflows.ts';

const rendererModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  jobs: z
    .custom<ArtifactRenderJobs>()
    .nullable()
    .describe(
      'The render queue. Null while artifact storage is not configured, when no content can have been uploaded to render.',
    ),
});

/**
 * The service that draws agents' artifacts in a browser. Its own key, holding `artifact:render`, claims the renders Mission Control queued for each variant and width a version declares, and posts back each page's overflow and a thumbnail. A version is settled once all of its renders have: accepted when each is `ok` within a pixel of overflow, rejected with `overflow` or `render-failed` problems otherwise. A sweep every minute gives up on renders the renderer claimed three times and never answered and on renders it never claimed within ten minutes, and tells again the verdicts that did not reach whatever waits on a settled artifact.
 */
export class RendererModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  private readonly workflows: DbosArtifactRenderWorkflows | null;

  constructor(input: z.input<typeof rendererModulePropsSchema>) {
    const props = rendererModulePropsSchema.parse(input);
    const { jobs } = props;
    this.workflows =
      jobs === null ? null : new DbosArtifactRenderWorkflows({ jobs });
    const routes =
      jobs === null
        ? null
        : new RendererRoutes({ authentication: props.authentication, jobs });
    this.plugin = async (app) => {
      routes?.register(app);
    };
  }

  registerWorkflows(): void {
    this.workflows?.registerWorkflows();
  }

  async activate(): Promise<void> {
    await this.workflows?.activate();
  }

  /** Wires the module from what the composition root already holds. Versions are settled on `verdicts`, which tells whatever waits on the artifact. */
  static on(props: {
    auth: Pick<AuthModule, 'agentAuthentication'>;
    artifacts: Pick<ArtifactsModule, 'artifacts' | 'renders' | 'store'>;
    verdicts: ArtifactVerdicts;
  }): RendererModule {
    const { artifacts, renders, store } = props.artifacts;
    return new RendererModule({
      authentication: props.auth.agentAuthentication,
      jobs:
        store === null
          ? null
          : new StoredArtifactRenderJobs({
              renders,
              artifacts,
              store,
              thumbnails: new ObjectThumbnailStore({ store }),
              settling: new StoredArtifactRenderSettling({
                artifacts,
                renders,
                verdicts: props.verdicts,
              }),
            }),
    });
  }
}
