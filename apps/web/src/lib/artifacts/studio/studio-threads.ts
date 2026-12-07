import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';

/** How a comment stands, as its thread says it. */
export type StudioThreadState = 'waiting' | 'addressed' | 'resolved';

/** One comment in the rail. */
export interface StudioThread {
  id: string;
  number: number;
  text: string;
  /** The version it was made on, “v2”. */
  on: string;
  /** What it is about: the variant, or the whole artifact for a general note. */
  where: string;
  /** What the pinned element said, `null` for a general note. */
  snippet: string | null;
  pinned: boolean;
  state: StudioThreadState;
  /** What the agent has done about it, in a line. */
  status: string;
  /** What the person can expect next, `null` once there is nothing to add. */
  detail: string | null;
}

/** The comments of an artifact as the Studio rail lists them. */
export class StudioThreads {
  /** The comments on `artifactId`, oldest first, so a reply reads below what it answers. Comments on the question's other artifacts are left out, as Studio shows one artifact. */
  static of(props: {
    comments: readonly ArtifactComment[];
    artifactId: string;
    agent: string;
  }): StudioThread[] {
    return props.comments
      .filter(({ artifactId }) => artifactId === props.artifactId)
      .toSorted(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.number - right.number,
      )
      .map((comment) =>
        StudioThreads.threadOf({ comment, agent: props.agent }),
      );
  }

  private static threadOf(props: {
    comment: ArtifactComment;
    agent: string;
  }): StudioThread {
    const { comment, agent } = props;
    const state = StudioThreads.stateOf(comment);
    return {
      id: comment.id,
      number: comment.number,
      text: comment.body,
      on: StudioWording.version(comment.version),
      where:
        comment.variantKey === null
          ? StudioWording.WHOLE_ARTIFACT
          : StudioWording.variant(comment.variantKey),
      snippet: comment.anchor?.textSnippet ?? null,
      pinned: comment.anchor !== null,
      state,
      ...StudioThreads.progressOf({ comment, state, agent }),
    };
  }

  private static stateOf(comment: ArtifactComment): StudioThreadState {
    if (comment.status === 'resolved') return 'resolved';
    return comment.status === 'addressed' ? 'addressed' : 'waiting';
  }

  private static progressOf(props: {
    comment: ArtifactComment;
    state: StudioThreadState;
    agent: string;
  }): Pick<StudioThread, 'status' | 'detail'> {
    const { comment, agent } = props;
    if (props.state === 'resolved') {
      return { status: StudioWording.RESOLVED, detail: null };
    }
    if (props.state === 'addressed' && comment.addressedInVersion !== null) {
      return {
        status: StudioWording.noteAddressed({
          agent,
          version: comment.addressedInVersion,
        }),
        detail: null,
      };
    }
    return {
      status: StudioWording.noteSent(agent),
      detail: StudioWording.noteWaiting(agent),
    };
  }
}
