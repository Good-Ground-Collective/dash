/** The database accepted a task write and returned no row to read back. */
export class TaskStoreWriteError extends Error {
  override name = 'TaskStoreWriteError';

  constructor(props: { record: 'task' | 'research thread' | 'task settings' }) {
    super(`Storing the ${props.record} returned no row.`);
  }
}

/** A task or default bench named a bench or thread that belongs to someone else. Nothing was stored. */
export class TaskOwnershipError extends Error {
  override name = 'TaskOwnershipError';
  readonly subject: 'bench' | 'thread';

  constructor(props: { subject: 'bench' | 'thread' }) {
    super(`The ${props.subject} belongs to another person.`);
    this.subject = props.subject;
  }
}
