import type { UndeliveredReason } from '#src/services/delivery-relay/delivery-relay.js';

const causes = {
  unconfigured: {
    why: 'no bench daemon is installed and the Dash relay has no configuration',
    until: 'Dash is set up here',
  },
  halted: {
    why: "Dash refused this machine's key and the relay has stopped",
    until: 'the key is replaced',
  },
  'invalid-configuration': {
    why: "no bench daemon is installed and the Dash relay's configuration is invalid (the details are in hooks.log)",
    until: 'the configuration is fixed',
  },
  'relay-not-started': {
    why: 'the Dash relay that delivers it could not be started (the details are in hooks.log)',
    until: 'a relay runs',
  },
} as const;

/** The sentence an agent is told when what it wrote can't leave this machine, so it does not tell the owner it was sent. */
export class UndeliveredNotice {
  static text(props: {
    subject: string;
    undelivered: Exclude<UndeliveredReason, undefined>;
  }): string {
    const { why, until } = causes[props.undelivered];

    return `${props.subject} is saved on this machine, but nothing here will deliver it to Dash: ${why}. The owner will not see it until ${until}.`;
  }
}
