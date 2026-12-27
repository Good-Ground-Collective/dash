/** The mapping holds no row for a row the table offered. */
export class MappingRowMissingError extends Error {
  override name = 'MappingRowMissingError';

  constructor(props: { row: string }) {
    super(`The mapping has no ${props.row} row`);
  }
}
