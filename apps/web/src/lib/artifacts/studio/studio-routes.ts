import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
import type { StudioNextStop } from '#lib/artifacts/studio/studio-next-stop.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

/** The places Open, Back and Send lead to around Studio. */
export class StudioRoutes {
  /** Studio on a question, at the artifact `artifactId` names when it is given. */
  static href(props: { questionId: string; artifactId?: string }): string {
    const path = ArtifactSheetWording.studioPath(props.questionId);
    return props.artifactId === undefined
      ? path
      : `${path}?artifact=${encodeURIComponent(props.artifactId)}`;
  }

  /** Whether Open on a question card goes to Studio, which is every screen wide enough to have it. A phone keeps the sheet. */
  static opensStudio(props: { phone: boolean }): boolean {
    return !props.phone;
  }

  /** Where Back returns: the page the person came from when it is on this site and is not itself a question page, else `fallback`. */
  static backHref(props: {
    from: URL | null;
    origin: string;
    fallback: string;
  }): string {
    const { from } = props;
    if (
      from === null ||
      from.origin !== props.origin ||
      from.pathname.startsWith('/questions/')
    ) {
      return props.fallback;
    }
    return `${from.pathname}${from.search}${from.hash}`;
  }

  /** Whether a click on a link is the plain primary click that navigates in place, not a modified one that opens it elsewhere. */
  static isPlainClick(event: MouseEvent): boolean {
    return (
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    );
  }

  /** The first artifact of the question that has a variant to show, which is what Studio opens. */
  static shownArtifactId(card: OpenQuestion): string | undefined {
    return (card.ask.artifacts ?? []).find(
      ({ variants }) => variants.length > 0,
    )?.artifactId;
  }

  /** The next waiting question after the one just sent: the first card still waiting after the sent card's place in `cards`, the whole deck, wrapping round. `position` is where the sent card stood, used when it has already left the deck so its successor took that place. Studio when the next has an artifact to show, else the question modal on it, else Home. */
  static after(props: {
    cards: readonly OpenQuestion[];
    sentId: string;
    position: number;
    /** Whether the question is still waiting for an answer, `true` for every question when not given. */
    isWaiting?: (questionId: string) => boolean;
  }): StudioNextStop {
    const { cards, sentId } = props;
    const isWaiting = props.isWaiting ?? (() => true);
    const sentAt = cards.findIndex((card) => card.ask.questionId === sentId);
    const start = sentAt === -1 ? props.position : sentAt + 1;
    for (let step = 0; step < cards.length; step += 1) {
      const next = cards[(start + step) % cards.length];
      if (
        next !== undefined &&
        next.ask.questionId !== sentId &&
        isWaiting(next.ask.questionId)
      ) {
        return StudioRoutes.stopAt(next);
      }
    }
    return { kind: 'home' };
  }

  /** Whether the move-on after Send goes back to the page Studio was opened from instead of onward: only when it was opened from the question stack on Home, and the next stop is not another Studio, which replaces this one in place. */
  static stepsBack(props: {
    stop: StudioNextStop;
    fromQuestions: boolean;
    returnsHome: boolean;
  }): boolean {
    return (
      props.stop.kind !== 'studio' && props.fromQuestions && props.returnsHome
    );
  }

  private static stopAt(next: OpenQuestion): StudioNextStop {
    const artifactId = StudioRoutes.shownArtifactId(next);
    return artifactId === undefined
      ? { kind: 'modal', questionId: next.ask.questionId }
      : {
          kind: 'studio',
          href: StudioRoutes.href({
            questionId: next.ask.questionId,
            artifactId,
          }),
        };
  }
}
