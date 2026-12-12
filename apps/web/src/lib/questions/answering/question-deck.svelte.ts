import { untrack } from 'svelte';
import { z } from 'zod';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';

const closingGraceMs = 1500;

export const questionDeckSveltePropsSchema = z.object({
  closings: z.custom<QuestionClosings>(
    (value) => value instanceof Object && 'closing' in value,
  ),
});

export type QuestionDeckSvelteProps = z.input<
  typeof questionDeckSveltePropsSchema
>;

/**
 * The cards in the question stack and the draft answer behind each. The card on show while the stack is open never
 * changes on its own: a question that closes, leaves the list or arrives does not move, remove or swap it, so the keys
 * and Send always act on the question the person is looking at. A closed card keeps its closing line and stays until
 * the person moves on, and then leaves at once and stays hidden, even if its question comes back closed, until the
 * question is unlisted with no closing line, or one that is leaving; a card the person sent from this tab is the
 * exception, and goes as soon as its answer is in. Cards that are not on show stay while their closing line has its
 * few seconds, a card whose send is on its way or waiting on Retry never leaves, and one that left the list without
 * this tab sending its answer waits a moment for the `question.closed` that says why, as Mission Control resolves the
 * item first and closes the question after. Closing the stack releases the card on show. Call `observe` with the open
 * questions inside an effect that runs before rendering, and read `cards` inside a reactive scope.
 */
export class QuestionDeckSvelte {
  private readonly closings: QuestionClosings;
  private readonly drafts = new Map<string, QuestionDraftSvelte>();
  private readonly graced = new Set<string>();
  private readonly movedOn = new Set<string>();
  private shown = $state.raw<readonly OpenQuestion[]>([]);
  private awaiting = $state.raw<ReadonlySet<string>>(new Set());
  private pinned: string | null = null;
  private lastLive: readonly OpenQuestion[] | null = null;

  constructor(props: QuestionDeckSvelteProps) {
    this.closings = questionDeckSveltePropsSchema.parse(props).closings;
  }

  get cards(): readonly OpenQuestion[] {
    return this.shown;
  }

  /** The draft answer for the card, kept while the card is in the stack. */
  draftOf(card: OpenQuestion): QuestionDraft {
    const { questionId } = card.ask;
    const held = this.drafts.get(questionId);
    if (held !== undefined) return held;

    const draft = new QuestionDraftSvelte({ ask: card.ask });
    this.drafts.set(questionId, draft);
    return draft;
  }

  /**
   * Pins the card the person is looking at, so a question that closed, left the list or arrived cannot hand its place,
   * and the keys and Send, to another card. Moving the pin on, or passing `null` once the stack is not showing a card,
   * lets the card it held go if it no longer needs an answer.
   */
  pin(questionId: string | null): void {
    if (this.pinned === questionId) return;
    const released = this.pinned;
    this.pinned = questionId;
    if (released !== null) this.letGoIfDone(released);
    if (this.lastLive !== null) this.observe(this.lastLive);
  }

  observe(live: readonly OpenQuestion[]): void {
    this.lastLive = live;
    for (const card of live) {
      if (this.closings.closing(card.ask.questionId) === null) {
        this.movedOn.delete(card.ask.questionId);
      }
    }
    const previous = untrack(() => this.shown);
    this.awaitClosings({ live, previous });
    const next = this.compose({ live, previous });

    for (const card of next) this.draftOf(card);
    const staying = new Set(next.map((card) => card.ask.questionId));
    for (const questionId of this.drafts.keys()) {
      if (
        !staying.has(questionId) &&
        !this.holdsDraft(questionId) &&
        !this.isPinned(questionId)
      ) {
        this.drafts.delete(questionId);
      }
    }

    const listed = new Set(live.map((card) => card.ask.questionId));
    for (const questionId of this.movedOn) {
      if (
        !listed.has(questionId) &&
        this.closings.closing(questionId)?.leaving !== false
      ) {
        this.movedOn.delete(questionId);
      }
    }

    const unchanged =
      next.length === previous.length &&
      next.every((card, index) => card === previous[index]);
    if (!unchanged) this.shown = next;
  }

  /** Lets a released card leave only when it no longer needs an answer. */
  private letGoIfDone(questionId: string): void {
    const open =
      this.lastLive?.some((card) => card.ask.questionId === questionId) ===
        true && this.closings.closing(questionId) === null;
    if (!open && !this.holdsDraft(questionId)) this.movedOn.add(questionId);
  }

  private awaitClosings(props: {
    live: readonly OpenQuestion[];
    previous: readonly OpenQuestion[];
  }): void {
    const liveIds = new Set(props.live.map((card) => card.ask.questionId));
    for (const questionId of liveIds) this.graced.delete(questionId);

    const departed = props.previous
      .map((card) => card.ask.questionId)
      .filter(
        (questionId) =>
          !liveIds.has(questionId) &&
          !this.graced.has(questionId) &&
          !this.isPinned(questionId) &&
          this.closings.closing(questionId) === null &&
          !this.closings.sentFromHere(questionId) &&
          !this.holdsDraft(questionId),
      );
    for (const questionId of departed) {
      this.graced.add(questionId);
      this.awaiting = new Set([...untrack(() => this.awaiting), questionId]);
      setTimeout(() => {
        this.awaiting = new Set(
          [...this.awaiting].filter((awaited) => awaited !== questionId),
        );
      }, closingGraceMs);
    }
  }

  private compose(props: {
    live: readonly OpenQuestion[];
    previous: readonly OpenQuestion[];
  }): OpenQuestion[] {
    const liveIds = new Set(props.live.map((card) => card.ask.questionId));
    const result = props.live.filter((card) => !this.isLeaving(card));

    props.previous.forEach((card, index) => {
      if (liveIds.has(card.ask.questionId) || !this.isOnShow(card)) return;
      result.splice(Math.min(index, result.length), 0, card);
    });
    return result;
  }

  private isPending(card: OpenQuestion): boolean {
    return this.holdsDraft(card.ask.questionId);
  }

  private isPinned(questionId: string): boolean {
    return (
      this.pinned === questionId && !this.closings.sentFromHere(questionId)
    );
  }

  private holdsDraft(questionId: string): boolean {
    const pending = this.drafts.get(questionId)?.pending ?? false;
    return pending && this.closings.closing(questionId) === null;
  }

  private isLeaving(card: OpenQuestion): boolean {
    const closing = this.closings.closing(card.ask.questionId);
    return (
      this.movedOn.has(card.ask.questionId) ||
      (closing?.leaving === true &&
        !this.isPending(card) &&
        !this.isPinned(card.ask.questionId))
    );
  }

  private isOnShow(card: OpenQuestion): boolean {
    const closing = this.closings.closing(card.ask.questionId);
    return (
      !this.movedOn.has(card.ask.questionId) &&
      ((closing !== null && !closing.leaving) ||
        this.isPending(card) ||
        this.isPinned(card.ask.questionId) ||
        this.awaiting.has(card.ask.questionId))
    );
  }
}
