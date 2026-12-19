import { MissionNoteAuthors } from '@good-ground-collective/agentic-communication-standards';

import type { MissionNote } from '#src/services/mission-memory/mission-note.js';
import type { MissionObservation } from '#src/services/mission-memory/mission-observation.js';
import { MissionPlace } from '#src/services/mission-memory/mission-place.js';

const lineBreaks = /\r\n|[\n\r\u2028\u2029]/;

/**
 * A note as quoted text. Its author and source stand on a line of their own, and every line of
 * what the note says starts with `> `, so a line inside a note cannot pass for the text around it.
 */
export class MissionNoteQuote {
  /** The line naming the note's kind, author, scope, ticket and date, then each line of its fields quoted. */
  static block(note: MissionNote): string {
    const quoted = MissionNoteQuote.fields(note).flatMap(([name, value]) =>
      `${name}: ${value}`.split(lineBreaks).map((line) => `> ${line}`),
    );

    return [`${MissionNoteQuote.heading(note)}:`, ...quoted].join('\n');
  }

  /** An observation on one line: who wrote it and where it is filed, then what it says, quoted. */
  static line(note: MissionObservation): string {
    const text = `${note.note} (useful when ${note.usefulWhen})`
      .split(lineBreaks)
      .join(' ')
      .replace(/\s+/g, ' ');

    return `${MissionNoteQuote.heading(note)}: > ${text}`;
  }

  private static heading(note: MissionNote): string {
    const ticket = note.ticket === null ? '' : `, ticket ${note.ticket}`;

    return `${note.kind} by ${MissionNoteAuthors.label(note.author)}, filed under ${MissionPlace.label(note.scope)}${ticket}, written ${note.writtenAt}`;
  }

  private static fields(note: MissionNote): [string, string][] {
    switch (note.kind) {
      case 'decision':
        return MissionNoteQuote.present({
          question: note.question,
          choice: note.choice,
          reason: note.reason,
        });
      case 'problem':
        return MissionNoteQuote.present({
          whatBroke: note.whatBroke,
          tried: note.tried,
          fixed: note.fixed,
          area: note.area,
        });
      case 'observation':
        return MissionNoteQuote.present({
          note: note.note,
          usefulWhen: note.usefulWhen,
        });
      case 'handoff':
        return MissionNoteQuote.present({
          whereThingsStand: note.whereThingsStand,
          next: note.next,
        });
    }
  }

  private static present(
    fields: Record<string, string | boolean | undefined>,
  ): [string, string][] {
    return Object.entries(fields).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, String(value)]],
    );
  }
}
