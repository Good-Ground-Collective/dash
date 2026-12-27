import type {
  ChosenField,
  MappableField,
  TrackerMapping,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
import {
  jiraPriorityField,
  PriorityView,
} from '#lib/tracker-mappings/priority-view.ts';

const jiraDueDateField: ChosenField = { id: 'duedate', name: 'Due date' };

export interface FieldOption {
  /** The field's id, or empty for the option that chooses none. */
  value: string;
  label: string;
  field: ChosenField | null;
}

export interface FieldChoice {
  options: FieldOption[];
  selected: string;
}

/** The fields a mapping's priority and due date selects offer, and the one in use. */
export class FieldChoices {
  /** Labels and each Project single-select field on GitHub, Priority and custom ones on Jira. */
  static priority(mapping: TrackerMapping): FieldChoice {
    const { field } = mapping.priority;
    const fixed =
      mapping.provider === 'jira'
        ? FieldChoices.option(jiraPriorityField)
        : { value: '', label: 'Labels', field: null };
    return {
      options: FieldChoices.offered({
        fixed: [fixed],
        listed: mapping.fields.filter(({ kind }) => kind === 'choice'),
        chosen: field,
      }),
      selected: PriorityView.fieldRead(mapping, field) ?? '',
    };
  }

  /** None, then Jira's Due date on a space, then each date field. */
  static dueDate(mapping: TrackerMapping): FieldChoice {
    const none: FieldOption = { value: '', label: 'None', field: null };
    const fixed =
      mapping.provider === 'jira'
        ? [none, FieldChoices.option(jiraDueDateField)]
        : [none];
    return {
      options: FieldChoices.offered({
        fixed,
        listed: mapping.fields.filter(({ kind }) => kind === 'date'),
        chosen: mapping.dueDateField,
      }),
      selected: mapping.dueDateField?.id ?? '',
    };
  }

  /** The chosen field stays offered when the tracker no longer lists it. */
  private static offered(props: {
    fixed: FieldOption[];
    listed: MappableField[];
    chosen: ChosenField | null;
  }): FieldOption[] {
    const options = new Map(
      props.fixed.map((option) => [option.value, option]),
    );
    const chosen = props.chosen === null ? [] : [props.chosen];
    for (const { id, name } of [...props.listed, ...chosen]) {
      if (!options.has(id)) {
        options.set(id, FieldChoices.option({ id, name }));
      }
    }
    return [...options.values()];
  }

  private static option(field: ChosenField): FieldOption {
    return { value: field.id, label: field.name, field };
  }
}
