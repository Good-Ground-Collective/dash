/** The mapping holds no row for a stage the table offered. */
export class MappingRowMissingError extends Error {
  override name = 'MappingRowMissingError';

  constructor(props: { stage: string }) {
    super(`The mapping has no ${props.stage} row`);
  }
}
