/** A `needs_you_item` row lacks the columns its kind requires, which the table's check constraint should have refused. */
export class NeedsYouItemRowMismatchError extends Error {
  override name = 'NeedsYouItemRowMismatchError';

  constructor(row: { id: string; kind: string }) {
    super(
      `Needs you item ${row.id} of kind ${row.kind} is missing its subject.`,
    );
  }
}
