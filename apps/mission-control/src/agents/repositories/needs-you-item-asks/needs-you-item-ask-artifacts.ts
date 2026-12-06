import type { NeedsYouAskArtifact } from '#src/agents/contracts/needs-you-ask.ts';
import type {
  ArtifactHistory,
  ArtifactVariant,
} from '#src/artifacts/contracts/artifact-records.ts';

/** The artifacts of a question as the Needs you item that asks it shows them. */
export class NeedsYouItemAskArtifacts {
  /** The artifacts that have an accepted version, each as its newest accepted version shows it with its count in `openComments`, in the order given. Thumbnails stay empty until a render of the version exists. */
  static of(
    histories: ArtifactHistory[],
    openComments: ReadonlyMap<string, number>,
  ): NeedsYouAskArtifact[] {
    return histories.flatMap(({ artifact, versions }) => {
      const accepted = versions.filter(({ status }) => status === 'accepted');
      const shown = accepted.at(-1);
      if (shown === undefined) {
        return [];
      }
      return [
        {
          artifactId: artifact.id,
          title: shown.title,
          kind: shown.kind,
          widths: shown.widths,
          version: shown.version,
          versions: accepted.length,
          openComments: openComments.get(artifact.id) ?? 0,
          variants: shown.variants.map((variant) =>
            NeedsYouItemAskArtifacts.variantOf(variant),
          ),
        },
      ];
    });
  }

  /** The artifacts of one question among `histories`. */
  static forQuestion(
    histories: ArtifactHistory[],
    openComments: ReadonlyMap<string, number>,
    questionId: string,
  ): NeedsYouAskArtifact[] {
    return NeedsYouItemAskArtifacts.of(
      histories.filter(({ artifact }) => artifact.questionId === questionId),
      openComments,
    );
  }

  private static variantOf(
    variant: ArtifactVariant,
  ): NeedsYouAskArtifact['variants'][number] {
    const shown: NeedsYouAskArtifact['variants'][number] = {
      key: variant.key,
      label: variant.label,
      thumbnails: {},
    };
    if (variant.description !== undefined) {
      shown.description = variant.description;
    }
    return shown;
  }
}
