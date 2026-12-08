import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

/** What the history entry of a Studio visit remembers, so Back can bring the question stack back when the visit began from it. */
export interface StudioVisitState {
  fromQuestions?: boolean;
}

/** Where the person goes once the answer from Studio has been sent. */
export type StudioNextStop =
  | { kind: 'studio'; href: string }
  | { kind: 'modal'; questionId: string }
  | { kind: 'home' };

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

  /** The first artifact of the question that has a variant to show, which is what Studio opens. */
  static shownArtifactId(card: OpenQuestion): string | undefined {
    return (card.ask.artifacts ?? []).find(
      ({ variants }) => variants.length > 0,
    )?.artifactId;
  }

  /** The next waiting question after the one just sent. `cards` are the questions waiting, `position` is where the sent one stood so its successor takes that place. Studio when the next has an artifact to show, else the question modal on it, else Home. */
  static after(props: {
    cards: readonly OpenQuestion[];
    sentId: string;
    position: number;
  }): StudioNextStop {
    const waiting = props.cards.filter(
      (card) => card.ask.questionId !== props.sentId,
    );
    const next = waiting[props.position % Math.max(waiting.length, 1)];
    if (next === undefined) return { kind: 'home' };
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
