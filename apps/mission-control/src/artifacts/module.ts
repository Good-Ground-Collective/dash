import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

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
import { S3ObjectStore } from '#src/artifacts/services/object-store/s3-object-store.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { ArtifactStorageSettings } from '#src/platform/definitions/artifact-storage/artifact-storage-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const artifactsModulePropsSchema = z.object({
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
 * Artifacts agents hand Dash: their versions, content objects and renders, and the object store the content lives in. It has no routes yet, so it only holds what the features built on it read and write through.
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
    this.plugin = async () => {};
  }

  /** Wires the module from what the composition root already holds, storing content in the bucket when `settings` is set. */
  static on(props: {
    database: Database;
    settings: ArtifactStorageSettings | null;
  }): ArtifactsModule {
    const { database, settings } = props;
    return new ArtifactsModule({
      objects: new DrizzleArtifactObjects({ database }),
      artifacts: new DrizzleArtifacts({ database }),
      renders: new DrizzleArtifactRenders({ database }),
      store: settings === null ? null : new S3ObjectStore(settings),
      origin: settings?.origin ?? null,
    });
  }
}
