import type {
  ChosenField,
  TrackerMapping,
  TrackerPriority,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
import type { OfferedValue } from '#lib/tracker-mappings/mapping-view.ts';

/** The id of Jira's system Priority, which a space that chose no field reads. */
export const jiraPriorityField: ChosenField = {
  id: 'priority',
  name: 'Priority',
};

export interface PriorityRow {
  priority: TrackerPriority;
  values: string[];
  /** The values of the priority field that no row holds. */
  offered: OfferedValue[];
}

/** A mapping as its Priority table shows it. */
export class PriorityView {
  /** The field priority is read from. Null for a GitHub organization reading labels. */
  static fieldRead(
    mapping: Pick<TrackerMapping, 'provider'>,
    chosen: ChosenField | null,
  ): string | null {
    const fallback = mapping.provider === 'jira' ? jiraPriorityField.id : null;
    return chosen?.id ?? fallback;
  }

  /**
   * A GitHub organization that chose no priority field, where each row reads the labels whose
   * names start with its own name and no value can be placed by hand.
   */
  static readsLabels(mapping: TrackerMapping): boolean {
    return PriorityView.fieldRead(mapping, mapping.priority.field) === null;
  }

  /** The field's values that no row holds: the tracker's options, then any others reads met. */
  static unplaced(mapping: TrackerMapping): OfferedValue[] {
    const { field, rows, values } = mapping.priority;
    const read = PriorityView.fieldRead(mapping, field);
    if (read === null) return [];

    const options =
      mapping.fields.find(
        (offered) => offered.kind === 'choice' && offered.id === read,
      )?.options ?? [];
    const counts = new Map(options.map((value) => [value, 0]));
    for (const { value, ticketCount } of values) {
      counts.set(value, ticketCount);
    }
    for (const value of rows.flatMap((row) => row.values)) {
      counts.delete(value);
    }
    return [...counts].map(([value, ticketCount]) => ({ value, ticketCount }));
  }

  static rows(mapping: TrackerMapping): PriorityRow[] {
    const offered = PriorityView.unplaced(mapping);
    return mapping.priority.rows.map((row) => ({ ...row, offered }));
  }

  /** The mapping with one P row replaced, as it will read once the change is saved. */
  static withRow(
    mapping: TrackerMapping,
    change: { priority: TrackerPriority; values: string[] },
  ): TrackerMapping {
    const rows = mapping.priority.rows.map((row) =>
      row.priority === change.priority
        ? { priority: row.priority, values: change.values }
        : row,
    );
    return { ...mapping, priority: { ...mapping.priority, rows } };
  }

  /** The mapping with another priority field. A field read anew starts with empty rows. */
  static withField(
    mapping: TrackerMapping,
    field: ChosenField | null,
  ): TrackerMapping {
    const { priority } = mapping;
    const isSameRead =
      PriorityView.fieldRead(mapping, priority.field) ===
      PriorityView.fieldRead(mapping, field);
    if (isSameRead) {
      return { ...mapping, priority: { ...priority, field } };
    }
    const rows = priority.rows.map((row) => ({ ...row, values: [] }));
    return { ...mapping, priority: { field, rows, values: [] } };
  }
}
