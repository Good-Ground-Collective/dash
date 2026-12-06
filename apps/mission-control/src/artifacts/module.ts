import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { ArtifactCommentsRoutes } from '#src/artifacts/exposures/artifact-comments-routes/artifact-comments-routes.ts';
import { ArtifactOriginRoutes } from '#src/artifacts/exposures/artifact-origin-routes/artifact-origin-routes.ts';
import {
  type ArtifactOriginVersions,
  DrizzleArtifactOriginVersions,
} from '#src/artifacts/repositories/artifact-origin-versions/artifact-origin-versions.ts';
import {
  type ArtifactComments,
  DrizzleArtifactComments,
} from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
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
import {
  type ArtifactCommenting,
  PublishingArtifactCommenting,
} from '#src/artifacts/services/artifact-commenting/artifact-commenting.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import { S3ObjectStore } from '#src/artifacts/services/object-store/s3-object-store.ts';
import { PublishingArtifacts } from '#src/artifacts/services/publishing-artifacts/publishing-artifacts.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { ArtifactStorageSettings } from '#src/platform/definitions/artifact-storage/artifact-storage-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const artifactsModulePropsSchema = z.object({
  objects: z.custom<ArtifactObjects>(),
  artifacts: z.custom<Artifacts>(),
  renders: z.custom<ArtifactRenders>(),
  comments: z.custom<ArtifactComments>(),
  commenting: z.custom<ArtifactCommenting>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  authentication: z.custom<AgentAuthentication>(),
  originVersions: z.custom<ArtifactOriginVersions>(),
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
 * Artifacts agents hand Dash: their versions, content objects and renders, and the object store the content lives in. It serves the comments a signed-in person makes on their agents' artifacts, tells the artifact origin which accepted versions it may serve, and holds what the features built on it read and write through.
 */
export class ArtifactsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly objects: ArtifactObjects;
  readonly artifacts: Artifacts;
  readonly renders: ArtifactRenders;
  readonly comments: ArtifactComments;
  readonly store: ObjectStore | null;
  readonly origin: string | null;

  constructor(input: z.input<typeof artifactsModulePropsSchema>) {
    const props = artifactsModulePropsSchema.parse(input);
    this.objects = props.objects;
    this.artifacts = props.artifacts;
    this.renders = props.renders;
    this.comments = props.comments;
    this.store = props.store;
    this.origin = props.origin;
    const routes = new ArtifactCommentsRoutes({
      commenting: props.commenting,
      identity: props.identity,
    });
    const originRoutes = new ArtifactOriginRoutes({
      authentication: props.authentication,
      versions: props.originVersions,
    });
    this.plugin = async (app) => {
      routes.register(app);
      originRoutes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds, storing content in the bucket when `settings` is set. Comments are announced to their owner on `liveEvents`. */
  static on(props: {
    database: Database;
    settings: ArtifactStorageSettings | null;
    auth: Pick<AuthModule, 'identity' | 'agentAuthentication'>;
    liveEvents: LiveEvents;
  }): ArtifactsModule {
    const { database, settings, liveEvents } = props;
    const comments = new DrizzleArtifactComments({ database });
    return new ArtifactsModule({
      originVersions: new DrizzleArtifactOriginVersions({ database }),
      authentication: props.auth.agentAuthentication,
      objects: new DrizzleArtifactObjects({ database }),
      artifacts: new PublishingArtifacts({
        artifacts: new DrizzleArtifacts({ database }),
        principals: new DrizzleServicePrincipalRepository({ database }),
        liveEvents,
      }),
      renders: new DrizzleArtifactRenders({ database }),
      comments,
      commenting: new PublishingArtifactCommenting({ comments, liveEvents }),
      identity: props.auth.identity,
      store: settings === null ? null : new S3ObjectStore(settings),
      origin: settings?.origin ?? null,
    });
  }
}
