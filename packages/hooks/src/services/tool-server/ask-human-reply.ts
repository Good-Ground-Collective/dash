import type { UndeliveredReason } from '#src/services/delivery-relay/delivery-relay.js';
import { UndeliveredNotice } from '#src/services/delivery-relay/undelivered-notice.js';

/** The text `ask_human` returns, which has to carry what the agent cannot work out alone: nothing delivers the answer to it, and sometimes nothing delivers the question. */
export class AskHumanReply {
  static text(props: {
    questionId: string;
    undelivered: UndeliveredReason;
  }): string {
    const { questionId } = props;

    return [
      AskHumanReply.sent(props),
      `Nothing delivers the answer to you by itself, and this call did not wait for it. Wait for it in the background: run \`dash-hooks await ${questionId}\` as a background command (a Bash call with run_in_background). It exits when the question is settled, which wakes you. Exit code 0 means answered, 2 timed out, 4 withdrawn or cancelled and 5 refused. Then call get_answer with questionId ${questionId} to read the reply.`,
      'Carry on with work that does not depend on the answer. Do not end your turn only to wait, and do not poll get_answer.',
    ].join('\n\n');
  }

  private static sent(props: {
    questionId: string;
    undelivered: UndeliveredReason;
  }): string {
    const { questionId, undelivered } = props;

    if (undelivered === undefined) {
      return `Question ${questionId} is queued in this machine's outbox, and the bench daemon or the relay delivers it to the owner in Dash.`;
    }

    return `${UndeliveredNotice.text({ subject: `Question ${questionId}`, undelivered })} If you need the answer now, ask in the terminal instead.`;
  }
}
