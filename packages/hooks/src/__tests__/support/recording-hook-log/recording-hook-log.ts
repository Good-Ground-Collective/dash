import type { HookLog } from '#src/services/hook-log/hook-log.js';

/** A `HookLog` that keeps what it is given, so a test can see what a hook reported. */
export class RecordingHookLog implements HookLog {
  readonly failures: { event: string; cause: unknown }[] = [];
  readonly notices: string[] = [];

  failure(props: { event: string; cause: unknown }): void {
    this.failures.push({ event: props.event, cause: props.cause });
  }

  notice(props: { message: string }): void {
    this.notices.push(props.message);
  }
}
