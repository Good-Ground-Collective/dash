import {
  type MissionNoteAuthor,
  MissionNoteAuthors,
  missionNoteTextLimit,
  missionProblemAreaLength,
} from '@good-ground-collective/agentic-communication-standards';
import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';
import { StudioAnsweredWording } from '#lib/artifacts/studio/studio-answered-wording.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
import type { ObjectiveNoteFieldRow } from '#lib/objectives/notes/objective-note-field-row.ts';
import type { ObjectiveNoteGroup } from '#lib/objectives/notes/objective-note-group.ts';
import type { ObjectiveNoteReplacementRow } from '#lib/objectives/notes/objective-note-replacement-row.ts';
import type { ObjectiveNoteRow } from '#lib/objectives/notes/objective-note-row.ts';

type NoteKind = ObjectiveNote['kind'];
type Replacement = NonNullable<ObjectiveNote['replacedBy']>;

const groupTitles = {
  decision: 'Decisions',
  problem: 'Problems',
  observation: 'Observations',
  handoff: 'Handoffs',
} satisfies Record<NoteKind, string>;

/** Who wrote a note, and where when that adds to the name. */
type Authorship = Pick<ObjectiveNoteRow, 'author' | 'place'>;

const kindOrder: readonly NoteKind[] = [
  'decision',
  'problem',
  'observation',
  'handoff',
];

/** The notes of an objective, as its page groups, words and filters them. */
export class ObjectiveNoteRows {
  /**
   * The notes by kind, each kind's notes in the order Mission Control sent them and a kind with
   * none left out. A chosen area leaves out the problems of every other area.
   */
  static groups(props: {
    notes: readonly ObjectiveNote[];
    area: string | null;
    now: Date;
    viewerId: string | null;
  }): ObjectiveNoteGroup[] {
    const shown = ObjectiveNoteArea.narrow(props);
    return kindOrder.flatMap((key) => {
      const rows = shown
        .filter((note) => note.kind === key)
        .map((note) =>
          ObjectiveNoteRows.rowOf({
            note,
            now: props.now,
            viewerId: props.viewerId,
          }),
        );
      return rows.length === 0 ? [] : [{ key, title: groupTitles[key], rows }];
    });
  }

  /**
   * Who wrote a note and where. A person’s answer is “You” when the viewer gave it, otherwise the
   * person’s name, and an agent is worded by the shared rule. When nobody is named, the place
   * stands in for the person.
   */
  static authorshipOf(props: {
    note: Pick<ObjectiveNote, 'author' | 'answeredBy'>;
    viewerId: string | null;
  }): Authorship {
    const { author, answeredBy } = props.note;
    if (author.kind === 'agent') {
      return { author: MissionNoteAuthors.label(author), place: null };
    }
    const place = ObjectiveNoteRows.placeOf(author);
    const person = StudioAnsweredWording.person({
      answeredBy,
      viewerId: props.viewerId,
    });
    return person === null
      ? { author: place, place: null }
      : { author: person, place };
  }

  private static placeOf(
    author: Extract<MissionNoteAuthor, { kind: 'owner' }>,
  ): string {
    return author.answeredIn === 'dash'
      ? StudioAnsweredWording.IN_DASH
      : StudioAnsweredWording.IN_TERMINAL;
  }

  private static rowOf(props: {
    note: ObjectiveNote;
    now: Date;
    viewerId: string | null;
  }): ObjectiveNoteRow {
    const { note, now, viewerId } = props;
    return {
      id: note.noteId,
      kind: note.kind,
      fields: ObjectiveNoteRows.fieldsOf(note),
      ...ObjectiveNoteRows.authorshipOf({ note, viewerId }),
      ticket: note.ticket,
      writtenAt: RelativeTime.since(new Date(note.writtenAt), now),
      writtenAtIso: note.writtenAt,
      area: note.kind === 'problem' ? note.area : null,
      fixed: note.kind === 'problem' ? note.fixed : null,
      isNew: note.isNew,
      replacement:
        note.replacedBy === null
          ? null
          : ObjectiveNoteRows.replacementOf({
              replacement: note.replacedBy,
              now,
              viewerId,
            }),
    };
  }

  private static replacementOf(props: {
    replacement: Replacement;
    now: Date;
    viewerId: string | null;
  }): ObjectiveNoteReplacementRow {
    const { replacement, now, viewerId } = props;
    return {
      headline: ObjectiveNoteRows.headlineOf(replacement),
      ...ObjectiveNoteRows.authorshipOf({ note: replacement, viewerId }),
      writtenAt: RelativeTime.since(new Date(replacement.writtenAt), now),
    };
  }

  private static headlineOf(note: Replacement): string {
    if (note.kind === 'decision') return note.choice;
    if (note.kind === 'problem') return note.whatBroke;
    if (note.kind === 'observation') return note.note;
    return note.whereThingsStand;
  }

  private static fieldsOf(note: ObjectiveNote): ObjectiveNoteFieldRow[] {
    const text = ObjectiveNoteRows.textField;
    if (note.kind === 'decision') {
      return [
        text('question', 'Question', note.question),
        text('choice', 'Choice', note.choice),
        text('reason', 'Reason', note.reason ?? ''),
      ];
    }
    if (note.kind === 'problem') {
      return [
        text('whatBroke', 'What broke', note.whatBroke),
        text('tried', 'What was tried', note.tried),
        { ...text('area', 'Area', note.area), limit: missionProblemAreaLength },
      ];
    }
    if (note.kind === 'observation') {
      return [
        text('note', 'Note', note.note),
        text('usefulWhen', 'Useful when', note.usefulWhen),
      ];
    }
    return [
      text('whereThingsStand', 'Where things stand', note.whereThingsStand),
      text('next', 'Next', note.next),
    ];
  }

  private static textField(
    name: string,
    label: string,
    value: string,
  ): ObjectiveNoteFieldRow {
    return { name, label, value, limit: missionNoteTextLimit };
  }
}
