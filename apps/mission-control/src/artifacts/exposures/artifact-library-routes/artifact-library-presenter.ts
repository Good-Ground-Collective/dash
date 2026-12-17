import type {
  ArtifactLibraryDetailResponse,
  ArtifactLibraryItem,
} from '#src/artifacts/contracts/artifact-library-response.ts';
import type {
  ArtifactLibraryDetail,
  ArtifactLibraryEntry,
} from '#src/artifacts/contracts/artifact-library-records.ts';
import type {
  ArtifactRenderRecord,
  ArtifactVariant,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactThumbnailUrls } from '#src/artifacts/contracts/artifact-thumbnail-urls.ts';

type Variant =
  ArtifactLibraryDetailResponse['versions'][number]['variants'][number];

/**
 * Shows the library's artifacts to their owner as their newest accepted version shows them. A variant is named by its key and label and never by the hash of its content, since the hash is the address that opens the file for anyone who has it. Thumbnails are the finished renders of a version under `thumbnailOrigin`; while it is null they are left out.
 */
export class ArtifactLibraryPresenter {
  /** The artifact as a list shows it, or nothing when it has no accepted version. */
  static item(props: {
    entry: ArtifactLibraryEntry;
    openComments: number;
    thumbnailOrigin: string | null;
  }): ArtifactLibraryItem[] {
    const { history } = props.entry;
    const accepted = ArtifactLibraryPresenter.acceptedOf(history.versions);
    const shown = accepted.at(-1);
    if (shown === undefined) {
      return [];
    }

    const [first] = shown.variants;
    return [
      {
        artifactId: history.artifact.id,
        versionId: shown.id,
        title: shown.title,
        kind: shown.kind,
        widths: shown.widths,
        version: shown.version,
        versions: accepted.length,
        reportedAt: props.entry.reportedAt,
        openComments: props.openComments,
        thumbnails:
          first === undefined
            ? {}
            : ArtifactLibraryPresenter.variantOf({
                variant: first,
                renders: history.renders,
                versionId: shown.id,
                thumbnailOrigin: props.thumbnailOrigin,
              }).thumbnails,
      },
    ];
  }

  /** The artifact with its accepted versions, oldest first, or nothing when it has none. */
  static detail(props: {
    detail: ArtifactLibraryDetail;
    openComments: number;
    thumbnailOrigin: string | null;
  }): ArtifactLibraryDetailResponse[] {
    const { history } = props.detail;
    const accepted = ArtifactLibraryPresenter.acceptedOf(history.versions);
    const shown = accepted.at(-1);
    if (shown === undefined) {
      return [];
    }

    return [
      {
        artifactId: history.artifact.id,
        title: shown.title,
        kind: shown.kind,
        openComments: props.openComments,
        openQuestionId: props.detail.openQuestionId,
        versions: accepted.map((version) => ({
          versionId: version.id,
          version: version.version,
          title: version.title,
          kind: version.kind,
          widths: version.widths,
          links: version.links,
          reportedAt: version.createdAt.toISOString(),
          variants: version.variants.map((variant) =>
            ArtifactLibraryPresenter.variantOf({
              variant,
              renders: history.renders,
              versionId: version.id,
              thumbnailOrigin: props.thumbnailOrigin,
            }),
          ),
        })),
      },
    ];
  }

  private static acceptedOf(
    versions: ArtifactVersionRecord[],
  ): ArtifactVersionRecord[] {
    return versions.filter(({ status }) => status === 'accepted');
  }

  private static variantOf(props: {
    variant: ArtifactVariant;
    renders: ArtifactRenderRecord[];
    versionId: string;
    thumbnailOrigin: string | null;
  }): Variant {
    const { variant, thumbnailOrigin } = props;
    const shown: Variant = {
      key: variant.key,
      label: variant.label,
      thumbnails: {},
    };
    if (variant.description !== undefined) {
      shown.description = variant.description;
    }
    if (thumbnailOrigin === null) {
      return shown;
    }

    for (const render of props.renders) {
      if (
        render.versionId === props.versionId &&
        render.variantKey === variant.key &&
        render.status === 'ok' &&
        render.thumbnailSha256 !== null
      ) {
        shown.thumbnails[render.width] = ArtifactThumbnailUrls.of({
          origin: thumbnailOrigin,
          sha256: render.thumbnailSha256,
        });
      }
    }
    return shown;
  }
}
