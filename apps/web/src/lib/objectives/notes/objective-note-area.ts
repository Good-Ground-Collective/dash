import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';

/**
 * The area filter of the Notes section: problems of one area, chosen through the page's address.
 */
export class ObjectiveNoteArea {
  static readonly PARAM = 'area';

  /** The area the address asks for, `null` when it asks for none or a blank one. */
  static of(url: URL): string | null {
    const area = url.searchParams.get(ObjectiveNoteArea.PARAM)?.trim() ?? '';
    return area === '' ? null : area;
  }

  /**
   * Every area a problem names, alphabetically, and the chosen area even when no problem names it.
   */
  static optionsOf(props: {
    notes: readonly ObjectiveNote[];
    area: string | null;
  }): string[] {
    const areas = props.notes.flatMap((note) =>
      note.kind === 'problem' ? [note.area] : [],
    );
    const chosen = props.area === null ? [] : [props.area];
    return [...new Set([...areas, ...chosen])].sort((left, right) =>
      left.localeCompare(right),
    );
  }

  /** The notes with every problem of another area left out. Without an area, all of them. */
  static narrow(props: {
    notes: readonly ObjectiveNote[];
    area: string | null;
  }): ObjectiveNote[] {
    const { notes, area } = props;
    if (area === null) return [...notes];
    return notes.filter(
      (note) => note.kind !== 'problem' || note.area === area,
    );
  }
}
