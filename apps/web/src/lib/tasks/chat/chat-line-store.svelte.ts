import { z } from 'zod';
import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';

export const chatLineStoreSveltePropsSchema = z.object({
  initial: z.array(z.custom<TranscriptEntry>()),
});

export type ChatLineStoreSvelteProps = z.input<
  typeof chatLineStoreSveltePropsSchema
>;

/**
 * The stored lines of one chat, in order, one per id. A line once delivered stays delivered,
 * whichever of its delivery and the line itself is heard of first.
 */
export class ChatLineStoreSvelte {
  private held = $state.raw<readonly TranscriptEntry[]>([]);
  private readonly deliveries = new Map<number, string>();

  constructor(props: ChatLineStoreSvelteProps) {
    this.keep(chatLineStoreSveltePropsSchema.parse(props).initial);
  }

  get all(): readonly TranscriptEntry[] {
    return this.held;
  }

  /** The number of the oldest owner line still waiting, or `null` when none waits. */
  get firstWaitingSeq(): number | null {
    return (
      this.held.find((line) => ChatLineStoreSvelte.isWaiting(line))?.seq ?? null
    );
  }

  at(seq: number): TranscriptEntry | null {
    return this.held.find((line) => line.seq === seq) ?? null;
  }

  /**
   * Holds `entries`, each replacing the line held under its id.
   */
  keep(entries: readonly TranscriptEntry[]): void {
    const byId = new Map(this.held.map((line) => [line.id, line]));
    for (const entry of entries) {
      const deliveredAt =
        entry.deliveredAt ??
        byId.get(entry.id)?.deliveredAt ??
        this.deliveries.get(entry.seq) ??
        null;
      byId.set(entry.id, { ...entry, deliveredAt });
    }
    this.held = [...byId.values()].toSorted((a, b) => a.seq - b.seq);
  }

  deliver(props: { seqs: readonly number[]; at: string }): void {
    for (const seq of props.seqs) this.deliveries.set(seq, props.at);
    this.held = this.held.map((line) =>
      ChatLineStoreSvelte.isWaiting(line) && props.seqs.includes(line.seq)
        ? { ...line, deliveredAt: props.at }
        : line,
    );
  }

  /** Whether `line` is an owner message the agent has yet to take in. */
  static isWaiting(line: TranscriptEntry): boolean {
    return line.role === 'owner' && line.deliveredAt === null;
  }
}
