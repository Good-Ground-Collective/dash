import { createSubscriber } from 'svelte/reactivity';
import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { ArtifactLiveEvents } from '#lib/artifacts/artifact-live-events.ts';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';
import { ArtifactSeenWatches } from '#lib/needs-you/seen/artifact-seen-watches.ts';
import type {
  NeedsYouAnswers,
  NeedsYouDismissals,
  NeedsYouReads,
} from '#lib/needs-you/http-needs-you.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type {
  QuestionAnswerEntry,
  QuestionDecision,
} from '#lib/questions/answering/question-answer-contracts.ts';
import type {
  AgentNeedsYouItem,
  ArtifactToLookAtNeedsYouItem,
  MentionNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';
import { NeedsYouLiveEvents } from '#lib/needs-you/needs-you-live-events.ts';
import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';
import { OpenNeedsYouItems } from '#lib/needs-you/open-needs-you-items.ts';

const maxResyncAttempts = 3;

/** A Needs you event the live client applied. */
type NeedsYouChange =
  | { type: 'opened' | 'resolved'; item: NeedsYouItem }
  | { type: 'answered'; itemId: string; questionId: string };

export const liveNeedsYouPropsSchema = z.object({
  initial: z
    .custom<readonly NeedsYouItem[]>((value) => Array.isArray(value))
    .describe('What the page was rendered with.'),
  stream: z.custom<LiveEventStream>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
  reads: z.custom<NeedsYouReads>(
    (value) => value instanceof Object && 'listOpen' in value,
  ),
  dismissals: z.custom<NeedsYouDismissals>(
    (value) => value instanceof Object && 'dismiss' in value,
  ),
  answers: z.custom<NeedsYouAnswers>(
    (value) => value instanceof Object && 'answer' in value,
  ),
});

export type LiveNeedsYouProps = z.input<typeof liveNeedsYouPropsSchema>;

/** The items Mission Control holds open for the signed-in person, as the shell shows them. A lost agent's item is among them for the Agents page's Dismiss, though Needs you does not show it: `NeedsYouSelection` picks what Needs you shows and counts. Read `items` inside a reactive scope. */
export interface NeedsYouFeed {
  readonly items: readonly NeedsYouItem[];
  /** Where the item's agent is running, such as “claude-code on studio-mini”. `null` until its session is known. */
  where(item: NeedsYouItem): string | null;
  /** Replaces the list with what the server just rendered, unless a live event landed since the last read of the list. Then the snapshot may be older than the event, so the list is read again instead. `null` is a client navigation, where the server skipped the read: the list stays as it is. */
  reset(props: { items: readonly NeedsYouItem[] | null }): void;
  /** The open item of a session that stopped responding, which Needs you does not count and the Agents page offers to dismiss. `null` when the session has none, or it was dismissed. */
  lostSession(props: {
    reportedBy: string;
    sessionId: string;
  }): AgentNeedsYouItem | null;
  /** Dismisses a lost agent's item, or clears a request the agent is waiting on (a permission prompt) from the person's Needs you without answering it, in Mission Control, and drops it from the list at once. Rejects, leaving the item listed, when Mission Control can't be reached or refuses. */
  dismiss(item: AgentNeedsYouItem): Promise<void>;
  /** Dismisses a mention's item in Mission Control, which hides the mention for good, and drops the item from the list at once. Rejects, leaving the item listed, when Mission Control can't be reached or refuses. */
  dismissMention(item: MentionNeedsYouItem): Promise<void>;
  /** Dismisses an artifact's “to look at” card in Mission Control, and drops it from the list at once. Rejects, leaving the card listed, when Mission Control can't be reached or refuses. */
  dismissArtifactCard(item: ArtifactToLookAtNeedsYouItem): Promise<void>;
  /** Marks the artifact as seen for as long as its page is open: each “to look at” card of the artifact, whether the list holds it now or receives it later (a live event, or a re-read), gets one dismiss request, which clears it the way Dismiss does. Only a page open in a browser calls it, never a `load` function, so prefetching and link previews leave the card alone. A request that fails leaves the card listed and is logged, and is not sent again while the page stays open. The returned function ends the watch. */
  watchArtifactOpen(props: { artifactId: string }): () => void;
  /** Sends the answers to the question, one entry per question in order, with the decision when it is a permission ask, and drops the question from the list at once, with its item when it was the last one open. Rejects, leaving the question listed, when Mission Control can't be reached or refuses, with a `QuestionClosedAnswerError` when the question had already closed. A refusal of a permission ask that isn't the viewer's reads the list again, which then says so. */
  answer(props: {
    question: OpenQuestion;
    answers: readonly QuestionAnswerEntry[];
    decision?: QuestionDecision | undefined;
  }): Promise<void>;
  /** Follows Mission Control's live events until the returned function is called. */
  start(): () => void;
}

/** Keeps the list current from `needs-you.opened` and `needs-you.resolved`, re-reads it when the comments of an artifact on an open question change, and re-reads it whenever the connection opens so events missed in between don't leave it stale. */
export class LiveNeedsYou implements NeedsYouFeed {
  private readonly stream: LiveEventStream;
  private readonly reads: NeedsYouReads;
  private readonly dismissals: NeedsYouDismissals;
  private readonly answers: NeedsYouAnswers;
  private readonly changed = new Set<() => void>();
  private readonly track = createSubscriber((update) => {
    this.changed.add(update);
    return () => {
      this.changed.delete(update);
    };
  });
  private open: OpenNeedsYouItems;
  private readonly resyncing = new Set<NeedsYouChange[]>();
  private readonly seen: ArtifactSeenWatches;
  private changes = 0;
  private changesAtLastRead = 0;

  constructor(props: LiveNeedsYouProps) {
    const valid = liveNeedsYouPropsSchema.parse(props);
    this.stream = valid.stream;
    this.reads = valid.reads;
    this.dismissals = valid.dismissals;
    this.answers = valid.answers;
    this.open = OpenNeedsYouItems.of(valid.initial);
    this.seen = new ArtifactSeenWatches({
      dismiss: (card) => this.dismissArtifactCard(card),
    });
  }

  get items(): readonly NeedsYouItem[] {
    this.track();
    return this.open.items;
  }

  where(item: NeedsYouItem): string | null {
    this.track();
    return NeedsYouWording.where(item);
  }

  lostSession(props: {
    reportedBy: string;
    sessionId: string;
  }): AgentNeedsYouItem | null {
    this.track();
    return (
      this.open.items.find(
        (item): item is AgentNeedsYouItem =>
          item.kind === 'stopped_responding' &&
          item.reportedBy === props.reportedBy &&
          item.sessionId === props.sessionId &&
          item.agentId === null,
      ) ?? null
    );
  }

  reset(props: { items: readonly NeedsYouItem[] | null }): void {
    if (props.items === null) return;

    if (this.changes !== this.changesAtLastRead) {
      void this.resync();
      return;
    }
    this.replace(OpenNeedsYouItems.of(props.items));
    this.changesAtLastRead = this.changes;
  }

  async dismiss(item: AgentNeedsYouItem): Promise<void> {
    const resolved = await this.dismissals.dismiss({ id: item.id });
    this.record({ type: 'resolved', item: resolved });
    this.replace(this.open.resolved(resolved));
  }

  async dismissMention(item: MentionNeedsYouItem): Promise<void> {
    await this.dismissals.dismissMention({
      provider: item.mention.provider,
      externalId: item.mention.externalId,
    });
    const resolved = { ...item, resolvedAt: new Date() };
    this.record({ type: 'resolved', item: resolved });
    this.replace(this.open.resolved(resolved));
  }

  async dismissArtifactCard(item: ArtifactToLookAtNeedsYouItem): Promise<void> {
    await this.dismissals.dismissArtifactCard({ id: item.id });
    const resolved = { ...item, resolvedAt: new Date() };
    this.record({ type: 'resolved', item: resolved });
    this.replace(this.open.resolved(resolved));
  }

  watchArtifactOpen(props: { artifactId: string }): () => void {
    return this.seen.watch({
      artifactId: props.artifactId,
      items: this.open.items,
    });
  }

  async answer(props: {
    question: OpenQuestion;
    answers: readonly QuestionAnswerEntry[];
    decision?: QuestionDecision | undefined;
  }): Promise<void> {
    const { item, ask } = props.question;
    try {
      await this.answers.answer({
        itemId: item.id,
        questionId: ask.questionId,
        answers: props.answers,
        decision: props.decision,
      });
    } catch (error) {
      if (
        error instanceof MissionControlError &&
        error.code === 'PERMISSION_ASK_NOT_YOURS'
      ) {
        void this.resync();
      }
      throw error;
    }
    const change = {
      type: 'answered',
      itemId: item.id,
      questionId: ask.questionId,
    } as const;
    this.record(change);
    this.replace(this.open.answered(change));
  }

  start(): () => void {
    const stopOpened = this.stream.subscribe({
      definition: NeedsYouLiveEvents.OPENED,
      onEvent: (item) => {
        this.record({ type: 'opened', item });
        this.replace(this.open.opened(item));
      },
      onOpen: () => void this.resync(),
    });
    const stopResolved = this.stream.subscribe({
      definition: NeedsYouLiveEvents.RESOLVED,
      onEvent: (item) => {
        this.record({ type: 'resolved', item });
        this.replace(this.open.resolved(item));
      },
    });

    const stopComments = this.stream.subscribe({
      definition: ArtifactLiveEvents.COMMENTS_CHANGED,
      onEvent: ({ artifactId }) => {
        if (!this.open.asksAbout(artifactId)) return;
        this.changes += 1;
        void this.resync();
      },
    });

    return () => {
      stopOpened();
      stopResolved();
      stopComments();
    };
  }

  private replace(open: OpenNeedsYouItems): void {
    this.changes += 1;
    this.open = open;
    this.notify();
    this.seen.listChanged(open.items);
  }

  private notify(): void {
    for (const update of this.changed) update();
  }

  private record(change: NeedsYouChange): void {
    for (const seen of this.resyncing) seen.push(change);
  }

  private replay(
    open: OpenNeedsYouItems,
    seen: readonly NeedsYouChange[],
  ): OpenNeedsYouItems {
    return seen.reduce((current, change) => {
      if (change.type === 'answered') return current.answered(change);
      return change.type === 'opened'
        ? current.opened(change.item)
        : current.resolved(change.item);
    }, open);
  }

  /** An event that lands while the read is in flight makes the read stale, so it goes again. When every attempt is overtaken, the last one applies its read and then the events that landed during it, which are newer than the read. A read that fails leaves the list as it is. */
  private async resync(): Promise<void> {
    const seen: NeedsYouChange[] = [];
    this.resyncing.add(seen);
    try {
      for (let attempt = 1; attempt <= maxResyncAttempts; attempt += 1) {
        const before = this.changes;
        seen.length = 0;
        const items = await this.reads.listOpen();

        const overtaken = this.changes !== before;
        if (overtaken && attempt < maxResyncAttempts) continue;

        const read = OpenNeedsYouItems.of(items);
        this.replace(overtaken ? this.replay(read, seen) : read);
        this.changesAtLastRead = this.changes;
        return;
      }
    } catch {
      return;
    } finally {
      this.resyncing.delete(seen);
    }
  }
}
