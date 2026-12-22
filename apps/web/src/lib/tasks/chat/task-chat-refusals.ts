import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** How a refused or failed message reads under the composer. */
export class TaskChatRefusals {
  static of(props: { error: unknown }): string {
    const { error } = props;
    if (!(error instanceof MissionControlError)) {
      return 'Dash couldn’t reach Mission Control. Your message was not sent.';
    }
    if (error.status === 401) return 'Sign in again to send a message.';
    if (error.status === 404) return 'That chat is gone, or isn’t yours.';
    if (error.status === 409) {
      return 'This chat has ended, so it can’t take a message.';
    }
    if (error.status === 422)
      return 'Mission Control didn’t accept that message.';
    return 'Mission Control didn’t take that message. Try again.';
  }
}
