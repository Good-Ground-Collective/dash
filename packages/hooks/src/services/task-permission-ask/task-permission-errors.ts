/** A task permission question that Mission Control would refuse, so nothing was written. */
export class TaskPermissionRefusedError extends Error {
  override name = 'TaskPermissionRefusedError';

  constructor(props: { detail: string }) {
    super(props.detail);
  }
}
