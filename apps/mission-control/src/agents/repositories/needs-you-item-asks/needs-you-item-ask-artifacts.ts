import type { NeedsYouAskArtifact } from '#src/agents/contracts/needs-you-ask.ts';
import { ArtifactThumbnailUrls } from '#src/artifacts/contracts/artifact-thumbnail-urls.ts';
import type {
  ArtifactHistory,
  ArtifactRenderRecord,
  ArtifactVariant,
} from '#src/artifacts/contracts/artifact-records.ts';

/** The artifacts of a question as the Needs you item that asks it shows them. */
export class NeedsYouItemAskArtifacts {
  /** The artifacts that have an accepted version, each as its newest accepted version shows it with its count in `openComments`, in the order given. A variant's thumbnails are the finished renders of that version, under `thumbnailOrigin`; a width with no render, or any width while `thumbnailOrigin` is null, is left out. */
  static of(props: {
    histories: ArtifactHistory[];
    openComments: ReadonlyMap<string, number>;
    thumbnailOrigin: string | null;
  }): NeedsYouAskArtifact[] {
    return props.histories.flatMap(({ artifact, versions, renders }) => {
      const accepted = versions.filter(({ status }) => status === 'accepted');
      const shown = accepted.at(-1);
      if (shown === undefined) {
        return [];
      }
      return [
        {
          artifactId: artifact.id,
          versionId: shown.id,
          title: shown.title,
          kind: shown.kind,
          widths: shown.widths,
          version: shown.version,
          versions: accepted.length,
          openComments: props.openComments.get(artifact.id) ?? 0,
          history: accepted.map(({ version, id, variants }) => ({
            version,
            versionId: id,
            variants: variants.map(NeedsYouItemAskArtifacts.historyVariantOf),
          })),
          variants: shown.variants.map((variant) =>
            NeedsYouItemAskArtifacts.variantOf({
              variant,
              renders: renders.filter(
                ({ versionId }) => versionId === shown.id,
              ),
              thumbnailOrigin: props.thumbnailOrigin,
            }),
          ),
        },
      ];
    });
  }

  /** The artifacts of one question among `histories`. */
  static forQuestion(props: {
    histories: ArtifactHistory[];
    openComments: ReadonlyMap<string, number>;
    thumbnailOrigin: string | null;
    questionId: string;
  }): NeedsYouAskArtifact[] {
    return NeedsYouItemAskArtifacts.of({
      ...props,
      histories: props.histories.filter(({ questionIds }) =>
        questionIds.includes(props.questionId),
      ),
    });
  }

  private static historyVariantOf(
    variant: ArtifactVariant,
  ): NeedsYouAskArtifact['history'][number]['variants'][number] {
    const entry: NeedsYouAskArtifact['history'][number]['variants'][number] = {
      key: variant.key,
      label: variant.label,
    };
    if (variant.description !== undefined) {
      entry.description = variant.description;
    }
    return entry;
  }

  private static variantOf(props: {
    variant: ArtifactVariant;
    renders: ArtifactRenderRecord[];
    thumbnailOrigin: string | null;
  }): NeedsYouAskArtifact['variants'][number] {
    const { variant } = props;
    const shown: NeedsYouAskArtifact['variants'][number] = {
      key: variant.key,
      label: variant.label,
      thumbnails: NeedsYouItemAskArtifacts.thumbnailsOf(props),
    };
    if (variant.description !== undefined) {
      shown.description = variant.description;
    }
    return shown;
  }

  private static thumbnailsOf(props: {
    variant: ArtifactVariant;
    renders: ArtifactRenderRecord[];
    thumbnailOrigin: string | null;
  }): NeedsYouAskArtifact['variants'][number]['thumbnails'] {
    const thumbnails: NeedsYouAskArtifact['variants'][number]['thumbnails'] =
      {};
    const { thumbnailOrigin } = props;
    if (thumbnailOrigin === null) {
      return thumbnails;
    }
    for (const render of props.renders) {
      if (
        render.variantKey === props.variant.key &&
        render.status === 'ok' &&
        render.thumbnailSha256 !== null
      ) {
        thumbnails[render.width] = ArtifactThumbnailUrls.of({
          origin: thumbnailOrigin,
          sha256: render.thumbnailSha256,
        });
      }
    }
    return thumbnails;
  }
}
