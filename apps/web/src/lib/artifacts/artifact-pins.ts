import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import type {
  ArtifactAnchor,
  ArtifactPinsMessage,
} from '#lib/artifacts/artifact-messages.ts';

type PinnedComment = ArtifactComment & { anchor: ArtifactAnchor };

/** The most pins Dash asks the frame to draw at once, matching the frame's own cap of 100. */
const maxPins = 100;

/** Which comments Dash asks a frame to pin. */
export class ArtifactPins {
  /** The first `maxPins` open comments, in number order, on `variantKey` of `artifactId` that are pinned to an element, numbered as the rail numbers it. Comments from earlier versions are included: the frame says which of them still match the version it shows, by selector and then text, and Dash never guesses. */
  static of(props: {
    comments: readonly ArtifactComment[];
    artifactId: string;
    variantKey: string;
  }): ArtifactPinsMessage['pins'] {
    return props.comments
      .filter(
        (comment): comment is PinnedComment =>
          comment.artifactId === props.artifactId &&
          comment.variantKey === props.variantKey &&
          comment.status !== 'resolved' &&
          comment.anchor !== null,
      )
      .toSorted((left, right) => left.number - right.number)
      .slice(0, maxPins)
      .map(({ number, anchor }) => ({ number, anchor }));
  }
}
