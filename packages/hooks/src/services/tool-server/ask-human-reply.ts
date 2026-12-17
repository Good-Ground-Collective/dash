/** Why nothing on this machine is carrying a question to Dash, or `undefined` when something will. */
export type UndeliveredReason =
  | 'unconfigured'
  | 'invalid-configuration'
  | 'halted'
  | 'relay-not-started'
  | undefined;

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

    if (undelivered === 'unconfigured') {
      return `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: no bench daemon is installed and the Dash relay has no configuration. The owner will not see it until Dash is set up here. If you need the answer now, ask in the terminal instead.`;
    }

    if (undelivered === 'halted') {
      return `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: Dash refused this machine's key and the relay has stopped. The owner will not see it until the key is replaced. If you need the answer now, ask in the terminal instead.`;
    }

    if (undelivered === 'invalid-configuration') {
      return `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: no bench daemon is installed and the Dash relay's configuration is invalid (the details are in hooks.log). The owner will not see it until the configuration is fixed. If you need the answer now, ask in the terminal instead.`;
    }

    if (undelivered === 'relay-not-started') {
      return `Question ${questionId} is saved on this machine, but the Dash relay that delivers it could not be started (the details are in hooks.log). The owner will not see it until a relay runs. If you need the answer now, ask in the terminal instead.`;
    }

    return `Question ${questionId} is queued in this machine's outbox, and the bench daemon or the relay delivers it to the owner in Dash.`;
  }
}
