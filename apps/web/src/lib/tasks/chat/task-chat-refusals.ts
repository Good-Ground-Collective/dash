import { MissionControlError } from '#lib/api/mission-control-error.ts';

const starterLeft =
  'The person who started this is no longer in the workspace, so it can’t run.';

/** How a refused or failed message reads under the composer. */
export class TaskChatRefusals {
  static of(props: { error: unknown }): string {
    const { error } = props;
    if (!(error instanceof MissionControlError)) {
      return 'Dash couldn’t reach Mission Control. Your message was not sent.';
    }
    if (error.status === 401) return 'Sign in again to send a message.';
    if (error.status === 404) return 'That chat is gone.';
    if (error.code === 'TASK_STARTER_LEFT') return starterLeft;
    if (error.status === 409) {
      return 'This chat has ended, so it can’t take a message.';
    }
    if (error.status === 422)
      return 'Mission Control didn’t accept that message.';
    return 'Mission Control didn’t take that message. Try again.';
  }

  /** How an image that would not upload reads under the composer: the message was not sent either. */
  static ofImage(props: { error: unknown }): string {
    const { error } = props;
    if (!(error instanceof MissionControlError)) {
      return 'Dash couldn’t reach Mission Control, so the images were not uploaded and your message was not sent.';
    }
    if (error.status === 401) return 'Sign in again to send images.';
    if (error.status === 404) return 'That chat is gone.';
    if (error.code === 'TASK_STARTER_LEFT') return starterLeft;
    if (error.status === 409) {
      return 'This chat has ended, so it can’t take images.';
    }
    if (error.status === 422) {
      return `Mission Control didn’t accept an image, so your message was not sent. ${error.message}`;
    }
    if (error.status === 503) {
      return 'Mission Control can’t take images right now, so your message was not sent.';
    }
    return 'An image did not upload, so your message was not sent. Try again.';
  }
}
