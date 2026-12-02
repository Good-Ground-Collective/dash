import type { MentionSyncOutcome } from '#src/mentions/contracts/mention-sync-outcome.ts';
import type { MentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';

/** A sync that is due for the connections it is given, answers each read as told, and notes which were read. `hold` keeps the next reads from finishing until `release` is called. */
export class ScriptedMentionSync implements MentionSync {
  readonly read: string[] = [];
  due: string[] = [];
  outcome: MentionSyncOutcome = { status: 'synced' };
  private held: Promise<void> | null = null;
  private releasing: (() => void) | null = null;

  async dueConnectionIds(): Promise<string[]> {
    return this.due;
  }

  async syncConnection(props: {
    connectionId: string;
  }): Promise<MentionSyncOutcome> {
    this.read.push(props.connectionId);
    await this.held;
    return this.outcome;
  }

  hold(): void {
    this.held = new Promise<void>((resolve) => {
      this.releasing = resolve;
    });
  }

  release(): void {
    this.releasing?.();
    this.held = null;
    this.releasing = null;
  }
}
