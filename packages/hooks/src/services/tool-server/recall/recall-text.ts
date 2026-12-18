import {
  type MissionMemory,
  MissionNoteAuthors,
  type MissionScopeKeyValue,
} from '@good-ground-collective/agentic-communication-standards';

type Note = MissionMemory['notes'][number];

/** The words of `recall`'s reply. They state what the notes are and never give the agent an instruction. */
export class RecallText {
  static found(props: {
    memory: MissionMemory;
    fetchedAt: string;
    now: Date;
    kind?: Note['kind'] | undefined;
  }): string {
    const { memory, fetchedAt, now, kind } = props;
    const place = RecallText.place(memory.scope);
    const age = RecallText.age({ fetchedAt, now });

    if (memory.notes.length === 0) {
      return `No ${kind === undefined ? '' : `${kind} `}notes are kept for ${place}, fetched ${age}.`;
    }

    return [
      `Notes kept for ${place}, fetched ${age}.`,
      ...memory.notes.map((note) => RecallText.note(note)),
    ].join('\n\n');
  }

  static noBench(): string {
    return "The notes cannot be read here: recall needs the bench daemon, which keeps a local copy of a mission's notes, and this machine has none. Notes can still be saved with remember.";
  }

  static noMission(): string {
    return 'This session runs no mission, so there are no notes to read.';
  }

  static notFetchedYet(scope: MissionScopeKeyValue): string {
    return `The bench daemon has not fetched the notes kept for ${RecallText.place(scope)} yet. This does not mean there are none.`;
  }

  /** The scope as people write it: `acme/tracker#978` for an epic, `acme/projects/3` for an initiative. */
  private static place(scope: MissionScopeKeyValue): string {
    if (scope.repository === '') {
      return `${scope.kind} ${scope.id}`;
    }

    return scope.kind === 'epic'
      ? `epic ${scope.repository}#${scope.id}`
      : `initiative ${scope.repository}/projects/${scope.id}`;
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

  /** A note's fields, every line of them quoted, under who wrote it and where it is filed. */
  private static note(note: Note): string {
    const ticket = note.ticket === null ? '' : `, ticket ${note.ticket}`;
    const heading = `${note.kind} by ${MissionNoteAuthors.label(note.author)}, filed under ${RecallText.place(note.scope)}${ticket}, written ${note.writtenAt}:`;
    const quoted = RecallText.fields(note).flatMap(([name, value]) =>
      `${name}: ${value}`.split('\n').map((line) => `> ${line}`),
    );

    return [heading, ...quoted].join('\n');
  }

  private static fields(note: Note): [string, string][] {
    switch (note.kind) {
      case 'decision':
        return RecallText.present({
          question: note.question,
          choice: note.choice,
          reason: note.reason,
        });
      case 'problem':
        return RecallText.present({
          whatBroke: note.whatBroke,
          tried: note.tried,
          fixed: note.fixed,
          area: note.area,
        });
      case 'observation':
        return RecallText.present({
          note: note.note,
          usefulWhen: note.usefulWhen,
        });
      case 'handoff':
        return RecallText.present({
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
