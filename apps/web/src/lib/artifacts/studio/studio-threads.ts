import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';

/** How a comment stands, as its thread says it. */
export type StudioThreadState =
  'waiting' | 'addressed' | 'detached' | 'resolved';

/** One comment in the rail. */
export interface StudioThread {
  id: string;
  number: number;
  text: string;
  /** The version it was made on, “v2”. */
  on: string;
  /** What it is about: the variant, or the whole artifact for a general note. */
  where: string;
  /** What the pinned element said, or the passage quoted, `null` for a general note. */
  snippet: string | null;
  pinned: boolean;
  state: StudioThreadState;
  /** What the agent has done about it, in a line. */
  status: string;
  /** What the person can expect next, `null` once there is nothing to add. */
  detail: string | null;
  /** The version that addressed the comment, which “See vN” shows, `null` while none has. */
  seeVersion: number | null;
}

/** The comments of an artifact as the Studio rail lists them. */
export class StudioThreads {
  /** The comments on `artifactId`, oldest first, so a reply reads below what it answers. Comments on the question's other artifacts are left out, as Studio shows one artifact. */
  static of(props: {
    comments: readonly ArtifactComment[];
    artifactId: string;
    /** The artifact's variants, which say whether a comment's variant letter is worth showing. */
    variants: readonly { key: string; label: string }[];
    agent: string;
    /** In the dialog a waiting comment says where it went, and nothing about what comes next. */
    inDialog?: boolean;
    /** The version the frames show, which a comment that lost its pin names. */
    shownVersion: number;
    /** The numbers of the comments a frame reported it found no element for. */
    detached: ReadonlySet<number>;
  }): StudioThread[] {
    return props.comments
      .filter(({ artifactId }) => artifactId === props.artifactId)
      .toSorted(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left.number - right.number,
      )
      .map((comment) =>
        StudioThreads.threadOf({
          comment,
          variants: props.variants,
          agent: props.agent,
          inDialog: props.inDialog === true,
          shownVersion: props.shownVersion,
          detached: props.detached,
        }),
      );
  }

  private static threadOf(props: {
    comment: ArtifactComment;
    variants: readonly { key: string; label: string }[];
    agent: string;
    inDialog: boolean;
    shownVersion: number;
    detached: ReadonlySet<number>;
  }): StudioThread {
    const { comment, agent } = props;
    const state = StudioThreads.stateOf({
      comment,
      detached: props.detached.has(comment.number),
    });
    return {
      id: comment.id,
      number: comment.number,
      text: comment.body,
      on: StudioWording.version(comment.version),
      where: StudioThreads.whereOf({ comment, variants: props.variants }),
      snippet: comment.anchor?.textSnippet ?? comment.textAnchor?.quote ?? null,
      pinned: comment.anchor !== null || comment.textAnchor !== null,
      state,
      seeVersion: state === 'resolved' ? null : comment.addressedInVersion,
      ...StudioThreads.progressOf({
        comment,
        state,
        agent,
        inDialog: props.inDialog,
        shownVersion: props.shownVersion,
      }),
    };
  }

  /** “Variant B” among several variants, the variant's own label for the only one. */
  private static whereOf(props: {
    comment: ArtifactComment;
    variants: readonly { key: string; label: string }[];
  }): string {
    const { variantKey } = props.comment;
    if (variantKey === null) return StudioWording.WHOLE_ARTIFACT;
    const only = props.variants[0];
    return StudioWording.isSingle(props.variants) && only?.key === variantKey
      ? only.label
      : StudioWording.variant(variantKey);
  }

  private static stateOf(props: {
    comment: ArtifactComment;
    detached: boolean;
  }): StudioThreadState {
    const { comment } = props;
    if (comment.status === 'resolved') return 'resolved';
    const pinned = comment.anchor !== null || comment.textAnchor !== null;
    if (pinned && props.detached) return 'detached';
    return comment.status === 'addressed' ? 'addressed' : 'waiting';
  }

  private static progressOf(props: {
    comment: ArtifactComment;
    state: StudioThreadState;
    agent: string;
    inDialog: boolean;
    shownVersion: number;
  }): Pick<StudioThread, 'status' | 'detail'> {
    const { comment, agent } = props;
    if (props.state === 'resolved') {
      return { status: StudioWording.RESOLVED, detail: null };
    }
    if (props.state === 'detached') {
      return {
        status: StudioWording.notAttached(props.shownVersion),
        detail: StudioWording.notAttachedDetail({
          made: comment.version,
          shown: props.shownVersion,
          subject: comment.textAnchor === null ? 'element' : 'passage',
        }),
      };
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
      detail: props.inDialog ? null : StudioWording.noteWaiting(agent),
    };
  }
}
