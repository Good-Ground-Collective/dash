import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';

import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';

const connectAnnouncementsPropsSchema = z.object({
  provider: z.string().min(1),
  listeners: z.custom<readonly ConnectListener[]>(),
});

/** Tells whoever reads a provider that a person has connected it. */
export interface ConnectAnnouncements {
  /** Each listener's failure is logged and never fails the connect or another listener: the next scheduled read catches up. */
  announce(props: {
    log: FastifyBaseLogger;
    userId: string;
    workspaceId: string;
  }): Promise<void>;
}

export class ListenerConnectAnnouncements implements ConnectAnnouncements {
  private readonly props: z.output<typeof connectAnnouncementsPropsSchema>;

  constructor(input: z.input<typeof connectAnnouncementsPropsSchema>) {
    this.props = connectAnnouncementsPropsSchema.parse(input);
  }

  async announce(props: {
    log: FastifyBaseLogger;
    userId: string;
    workspaceId: string;
  }): Promise<void> {
    const { provider, listeners } = this.props;
    for (const listener of listeners) {
      try {
        await listener.connected({
          provider,
          userId: props.userId,
          workspaceId: props.workspaceId,
        });
      } catch (error) {
        props.log.error(
          {
            provider,
            error:
              error instanceof Error
                ? `${error.name}: ${error.message}`
                : 'unknown',
          },
          'Starting a read after connecting failed',
        );
      }
    }
  }
}
