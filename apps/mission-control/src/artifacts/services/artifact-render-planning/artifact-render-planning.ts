import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type {
  ArtifactProblem,
  ArtifactVariant,
  ArtifactVersionRecord,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { artifactRenderViewports } from '#src/artifacts/definitions/artifact-render-viewports/artifact-render-viewports.ts';
import type { ArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import { ArtifactRenderFindings } from '#src/artifacts/services/artifact-render-findings/artifact-render-findings.ts';
import type { ImageThumbnails } from '#src/artifacts/services/image-thumbnails/image-thumbnails.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { ThumbnailStore } from '#src/artifacts/services/thumbnail-store/thumbnail-store.ts';

/** Where a version stands once its renders are planned: still waiting on a renderer, or judged with the problems found, none meaning it may be shown. */
export type ArtifactRenderPlan =
  { kind: 'awaiting' } | { kind: 'checked'; problems: ArtifactProblem[] };

export interface ArtifactRenderPlanning {
  /** Queues what a renderer must check for a version and makes what needs no browser. The variants of every kind but images are queued at each width the version declares, and the image variants get their thumbnails now. Planning the same version again changes nothing. */
  plan(props: {
    workspaceId: string;
    principalId: string;
    version: ArtifactVersionRecord;
  }): Promise<ArtifactRenderPlan>;
}

const storedArtifactRenderPlanningPropsSchema = z.object({
  renders: z.custom<ArtifactRenders>(),
  images: z.custom<ImageThumbnails>(),
  storage: z
    .object({
      store: z.custom<ObjectStore>(),
      thumbnails: z.custom<ThumbnailStore>(),
    })
    .nullable()
    .describe(
      'Where image content is read from and thumbnails are kept. Null while artifact storage is not configured, when no content can have been uploaded.',
    ),
});

/** Plans renders in the render queue. Images skip the browser: their thumbnail is made here and their renders are recorded finished. */
export class StoredArtifactRenderPlanning implements ArtifactRenderPlanning {
  private readonly renders: ArtifactRenders;
  private readonly images: ImageThumbnails;
  private readonly storage: {
    store: ObjectStore;
    thumbnails: ThumbnailStore;
  } | null;

  constructor(props: z.input<typeof storedArtifactRenderPlanningPropsSchema>) {
    const parsed = storedArtifactRenderPlanningPropsSchema.parse(props);
    this.renders = parsed.renders;
    this.images = parsed.images;
    this.storage = parsed.storage;
  }

  async plan(props: {
    workspaceId: string;
    principalId: string;
    version: ArtifactVersionRecord;
  }): Promise<ArtifactRenderPlan> {
    const { version } = props;
    const { storage } = this;
    if (storage === null || ArtifactRenderFindings.expected(version) === 0) {
      return { kind: 'checked', problems: [] };
    }

    const problems: ArtifactProblem[] = [];
    for (const variant of version.variants) {
      for (const width of version.widths) {
        if (version.kind === 'image') {
          problems.push(
            ...(await this.thumbnail({
              workspaceId: props.workspaceId,
              principalId: props.principalId,
              storage,
              version,
              variant,
              width,
            })),
          );
        } else {
          await this.renders.queue({
            workspaceId: props.workspaceId,
            versionId: version.id,
            variantKey: variant.key,
            width,
          });
        }
      }
    }
    if (problems.length > 0) {
      return { kind: 'checked', problems };
    }

    const found = ArtifactRenderFindings.problemsOf({
      version,
      renders: await this.renders.forVersion({ versionId: version.id }),
    });
    return found === null
      ? { kind: 'awaiting' }
      : { kind: 'checked', problems: found };
  }

  private async thumbnail(props: {
    workspaceId: string;
    principalId: string;
    storage: { store: ObjectStore; thumbnails: ThumbnailStore };
    version: ArtifactVersionRecord;
    variant: ArtifactVariant;
    width: ArtifactWidth;
  }): Promise<ArtifactProblem[]> {
    const { variant, width } = props;
    const stored = await props.storage.store.get(
      ArtifactObjectKeys.of({
        principalId: props.principalId,
        sha256: variant.sha256,
      }),
    );
    const png =
      stored === null
        ? null
        : await this.images.make({
            bytes: stored.bytes,
            mediaType: variant.mediaType,
            maxWidth: artifactRenderViewports[width].width,
          });
    if (png === null) {
      return [
        {
          code: 'render-failed',
          message: `Variant “${variant.key}” is not an image Dash can read.`,
          width,
        },
      ];
    }

    await this.renders.recordRendered({
      workspaceId: props.workspaceId,
      versionId: props.version.id,
      variantKey: variant.key,
      width,
      overflowPx: 0,
      thumbnailSha256: await props.storage.thumbnails.keep({ png }),
    });
    return [];
  }
}
