import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type { ArtifactTextPinsMessage } from '#lib/artifacts/artifact-messages.ts';
import type { ArtifactTextAnchor } from '#lib/artifacts/passages/artifact-text-anchor.ts';

type PassageComment = ArtifactComment & { textAnchor: ArtifactTextAnchor };

/** The most passages Dash asks the frame to mark at once, matching the frame's own cap of 100. */
const maxPins = 100;

/** Which comments Dash asks a document's frame to mark. */
export class ArtifactTextPins {
  /** The first `maxPins` open comments, in number order, on `variantKey` of `artifactId` that are pinned to a passage, numbered as the rail numbers it. Comments from earlier versions are included: the frame says which of them still have their quote, with its context, in the version it shows, and Dash never guesses. */
  static of(props: {
    comments: readonly ArtifactComment[];
    artifactId: string;
    variantKey: string;
  }): ArtifactTextPinsMessage['pins'] {
    return props.comments
      .filter(
        (comment): comment is PassageComment =>
          comment.artifactId === props.artifactId &&
          comment.variantKey === props.variantKey &&
          comment.status !== 'resolved' &&
          comment.textAnchor !== null,
      )
      .toSorted((left, right) => left.number - right.number)
      .slice(0, maxPins)
      .map(({ number, textAnchor }) => ({ number, textAnchor }));
  }
}
