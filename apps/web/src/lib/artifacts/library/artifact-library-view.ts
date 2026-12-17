import type { ArtifactLibraryDetail } from '#lib/api/artifacts/artifact-library-contracts.ts';
import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

type Variant = NeedsYouAskArtifact['variants'][number];

/** An artifact of the library shaped as the Studio stage takes it, so the same frames, version menu and comment threads show it with no question around it. */
export class ArtifactLibraryView {
  /** The artifact as its newest accepted version shows it, with every accepted version in its history. `null` when it has none. */
  static asked(detail: ArtifactLibraryDetail): NeedsYouAskArtifact | null {
    const newest = detail.versions.at(-1);
    if (newest === undefined) return null;

    return {
      artifactId: detail.artifactId,
      versionId: newest.versionId,
      title: newest.title,
      kind: newest.kind,
      widths: newest.widths,
      version: newest.version,
      versions: detail.versions.length,
      openComments: detail.openComments,
      history: detail.versions.map((version) => ({
        version: version.version,
        versionId: version.versionId,
        variants: version.variants.map((variant) =>
          ArtifactLibraryView.variantOf(variant),
        ),
      })),
      variants: newest.variants.map((variant) =>
        ArtifactLibraryView.variantOf(variant),
      ),
    };
  }

  /** The ticket the newest accepted version names, `undefined` when it names none. */
  static ticketOf(detail: ArtifactLibraryDetail): string | undefined {
    return detail.versions.at(-1)?.links?.ticket;
  }

  private static variantOf(
    variant: ArtifactLibraryDetail['versions'][number]['variants'][number],
  ): Variant {
    const shown: Variant = {
      key: variant.key,
      label: variant.label,
      thumbnails: variant.thumbnails,
    };
    if (variant.description !== undefined) {
      shown.description = variant.description;
    }
    return shown;
  }
}
