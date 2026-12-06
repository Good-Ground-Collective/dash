import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

const stopPollerPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  mailbox: z.instanceof(MissionControlMailbox),
  log: z.custom<HookLog>(),
});

export type StopPollerProps = z.input<typeof stopPollerPropsSchema>;

/** Brings the stop requests made in Dash to the sessions they name. */
export interface StopPoller {
  /** Fetches, writes and acknowledges the stops waiting; `true` when it handled any. Throws when Mission Control can't be reached or refuses the key. */
  pollOnce(): Promise<boolean>;
}

/**
 * A `StopPoller` that writes each stop to `<session>/inbox/<envelope id>.stop.json`, built under a
 * dot-name with mode 0600 and then renamed into place, and acknowledges it once the file is there.
 * Mission Control returns a stop until it is acknowledged, so the poller keeps no state: a stop
 * fetched again after a crash between its write and its acknowledgement finds its file and is just
 * acknowledged. A stop for a session with no mailbox folder on this machine is neither written nor
 * acknowledged, because another machine's forwarder may own that session. A file that can't be
 * written, or a folder or file that can't be checked for any reason but not existing, is logged and
 * left unacknowledged so the stop comes back on the next poll. The stop's content is data and is never interpreted.
 */
export class MailboxStopPoller implements StopPoller {
  private readonly config: HooksConfig;
  private readonly mailbox: MissionControlMailbox;
  private readonly log: HookLog;

  constructor(props: StopPollerProps) {
    const valid = stopPollerPropsSchema.parse(props);

    this.config = valid.config;
    this.mailbox = valid.mailbox;
    this.log = valid.log;
  }

  async pollOnce(): Promise<boolean> {
    const stops = await this.mailbox.fetchStops();
    const written: string[] = [];

    for (const stop of stops) {
      const mailbox = new SessionMailbox({
        root: this.config.mailboxRoot,
        sessionId: stop.payload.sessionId,
      });
      try {
        if (await InboxFile.exists(mailbox.sessionDirectory)) {
          await InboxFile.writeOnce(
            mailbox.stopFile(stop.id),
            JSON.stringify(stop),
          );
          written.push(stop.id);
        }
      } catch (cause) {
        this.log.failure({ event: 'relay', cause, now: new Date() });
      }
    }

    if (written.length === 0) {
      return false;
    }
    await this.mailbox.ackStops(written);
    return true;
  }
}
