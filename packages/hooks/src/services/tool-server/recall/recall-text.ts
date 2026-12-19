import type {
  MissionMemory,
  MissionScopeKeyValue,
} from '@good-ground-collective/agentic-communication-standards';

import type { MissionNote } from '#src/services/mission-memory/mission-note.js';
import { MissionNoteQuote } from '#src/services/mission-memory/mission-note-quote.js';
import { MissionScopeLabel } from '#src/services/mission-memory/mission-scope-label.js';

/** The words of `recall`'s reply. They state what the notes are and never give the agent an instruction. */
export class RecallText {
  static found(props: {
    memory: MissionMemory;
    fetchedAt: string;
    now: Date;
    kind?: MissionNote['kind'] | undefined;
  }): string {
    const { memory, fetchedAt, now, kind } = props;
    const place = MissionScopeLabel.label(memory.scope);
    const age = RecallText.age({ fetchedAt, now });

    if (memory.notes.length === 0) {
      return `No ${kind === undefined ? '' : `${kind} `}notes are kept for ${place}, fetched ${age}.`;
    }

    return [
      `Notes kept for ${place}, fetched ${age}.`,
      ...memory.notes.map((note) => MissionNoteQuote.block(note)),
    ].join('\n\n');
  }

  static noBench(): string {
    return "The notes cannot be read here: recall needs the bench daemon, which keeps a local copy of a mission's notes, and this machine has none. Notes can still be saved with remember.";
  }

  static noMission(): string {
    return 'This session runs no mission, so there are no notes to read.';
  }

  static notFetchedYet(scope: MissionScopeKeyValue): string {
    return `The bench daemon has not fetched the notes kept for ${MissionScopeLabel.label(scope)} yet. This does not mean there are none.`;
  }

  private static age(props: { fetchedAt: string; now: Date }): string {
    const seconds = Math.max(
      0,
      Math.round((props.now.getTime() - Date.parse(props.fetchedAt)) / 1000),
    );
    const units: [string, number][] = [
      ['day', 86_400],
      ['hour', 3_600],
      ['minute', 60],
      ['second', 1],
    ];
    const [name, size] = units.find(([, length]) => seconds >= length) ?? [
      'second',
      1,
    ];
    const count = Math.floor(seconds / size);

    return `${count} ${name}${count === 1 ? '' : 's'} ago`;
  }
}
