import type {
  MappableField,
  MappedField,
} from '#lib/api/field-mapping/field-mapping-contracts.ts';

/** The fields a picker offers. */
export class MappableFieldOptions {
  /**
   * The fields of one kind. The chosen field stays offered while the list is unread or no longer
   * holds it, so the picker always shows what is stored.
   */
  static of(props: {
    fields: readonly MappableField[];
    kind: MappableField['kind'];
    chosen: MappedField | null;
  }): MappedField[] {
    const offered = props.fields
      .filter((field) => field.kind === props.kind)
      .map(({ id, name }) => ({ id, name }));
    const { chosen } = props;
    return chosen === null || offered.some(({ id }) => id === chosen.id)
      ? offered
      : [chosen, ...offered];
  }
}
