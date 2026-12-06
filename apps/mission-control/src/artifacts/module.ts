import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { ArtifactUploadRoutes } from '#src/artifacts/exposures/artifact-upload-routes/artifact-upload-routes.ts';
import {
  type ArtifactObjects,
  DrizzleArtifactObjects,
} from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import {
  type ArtifactRenders,
  DrizzleArtifactRenders,
} from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import {
  type Artifacts,
  DrizzleArtifacts,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import { StoredArtifactUploads } from '#src/artifacts/services/artifact-uploads/artifact-uploads.ts';
import { S3ObjectStore } from '#src/artifacts/services/object-store/s3-object-store.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { ArtifactStorageSettings } from '#src/platform/definitions/artifact-storage/artifact-storage-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const artifactsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  objects: z.custom<ArtifactObjects>(),
  artifacts: z.custom<Artifacts>(),
  renders: z.custom<ArtifactRenders>(),
  store: z
    .custom<ObjectStore>()
    .nullable()
    .describe(
      'Where artifact content is kept. Null while artifact storage is not configured.',
    ),
  origin: z
    .url()
    .nullable()
    .describe(
      'The origin that serves artifact content to browsers. Null while artifact storage is not configured.',
    ),
});

/**
 * Artifacts agents hand Dash: their versions, content objects and renders, and the object store the content lives in. While artifact storage is configured, `PUT /api/agents/:reporterName/artifacts/:sha256` takes the content a forwarder uploads before it posts the `agent.artifact` that names it, and `HEAD` on the same path says whether Dash already holds it.
 */
export class ArtifactsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly objects: ArtifactObjects;
  readonly artifacts: Artifacts;
  readonly renders: ArtifactRenders;
  readonly store: ObjectStore | null;
  readonly origin: string | null;

  constructor(input: z.input<typeof artifactsModulePropsSchema>) {
    const props = artifactsModulePropsSchema.parse(input);
    this.objects = props.objects;
    this.artifacts = props.artifacts;
    this.renders = props.renders;
    this.store = props.store;
    this.origin = props.origin;
    const store = props.store;
    const routes =
      store === null
        ? null
        : new ArtifactUploadRoutes({
            authentication: props.authentication,
            uploads: new StoredArtifactUploads({
              objects: props.objects,
              store,
            }),
          });
    this.plugin = async (app) => {
      routes?.register(app);
    };
  }

  /** Wires the module from what the composition root already holds, storing content in the bucket when `settings` is set. */
  static on(props: {
    database: Database;
    settings: ArtifactStorageSettings | null;
    auth: Pick<AuthModule, 'agentAuthentication'>;
  }): ArtifactsModule {
    const { database, settings } = props;
    return new ArtifactsModule({
      authentication: props.auth.agentAuthentication,
      objects: new DrizzleArtifactObjects({ database }),
      artifacts: new DrizzleArtifacts({ database }),
      renders: new DrizzleArtifactRenders({ database }),
      store: settings === null ? null : new S3ObjectStore(settings),
      origin: settings?.origin ?? null,
    });
  }
}
