import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';

import type { ConnectErrorReason } from '#src/connections/contracts/connections.ts';
import {
  AccountLinkedElsewhereError,
  InstallationInOtherWorkspaceError,
  InstallationNotYoursError,
} from '#src/connections/errors.ts';

const connectFailuresPropsSchema = z.object({
  provider: z.string().min(1),
});

/** What a person is told when linking their account or recording an installation fails. */
export interface ConnectFailures {
  /** The reason for `error`. An error with no reason of its own is logged and answers `provider`. */
  reasonFor(props: {
    log: FastifyBaseLogger;
    error: unknown;
  }): ConnectErrorReason;
}

export class LoggedConnectFailures implements ConnectFailures {
  private readonly provider: string;

  constructor(input: z.input<typeof connectFailuresPropsSchema>) {
    this.provider = connectFailuresPropsSchema.parse(input).provider;
  }

  /** Logs only the error's name and message: a provider's error object can carry the failed request, secrets included. */
  reasonFor(props: {
    log: FastifyBaseLogger;
    error: unknown;
  }): ConnectErrorReason {
    const { log, error } = props;
    if (error instanceof InstallationNotYoursError) {
      return 'not-yours';
    }
    if (error instanceof AccountLinkedElsewhereError) {
      return 'linked-elsewhere';
    }
    if (error instanceof InstallationInOtherWorkspaceError) {
      return 'other-workspace';
    }

    log.error(
      {
        provider: this.provider,
        error:
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : 'unknown',
      },
      'Connecting a provider account failed',
    );
    return 'provider';
  }
}
