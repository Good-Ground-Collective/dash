import {
  type ConnectFlow,
  InstallationNotFoundError,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import { SuspensionRecheckNotRegisteredError } from '#src/connections/errors.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const scheduleName = 'connections-suspension-recheck-every-15-minutes';
/** The most suspended connections one run asks about, the same cap as a scheduled feed read. */
const maxConnectionsPerRun = 50;

const suspensionRecheckPropsSchema = z.object({
  flows: z.custom<ReadonlyMap<string, ConnectFlow>>(
    (value) => value instanceof Map,
  ),
  connections: z.custom<ConnectionRepository>(),
  listeners: z.array(z.custom<ConnectListener>()).readonly().default([]),
});

export type SuspendedInstallation = {
  provider: string;
  installationId: string;
};

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Lifts a recorded suspension the provider no longer reports, without waiting for its webhook. */
export interface SuspensionRecheck {
  /** Suspended owned connections to ask about, least recently updated first. */
  due(): Promise<SuspendedInstallation[]>;
  /** Asks the provider again. Reads the installation and returns true once the suspension has lifted and stays lifted after the write; a failed ask goes to the back of `due()`, and an installation the provider no longer has is removed. */
  recheck(installation: SuspendedInstallation): Promise<boolean>;
}

/**
 * Every 15 minutes, asks the provider about each suspended connection in turn. A connection still
 * suspended, or one the provider failed to answer for, is touched, so the next run asks about
 * others first. One whose suspension has lifted is read again, then the provider is asked once
 * more: a suspend delivery that landed between the read and the write would otherwise be
 * overwritten, so a suspension found then is recorded again and not announced. A lifted
 * suspension that holds is announced to the listeners, so a lost unsuspend delivery heals by
 * itself. One the provider no longer has was uninstalled without its delivery arriving, so its
 * connection is removed.
 */
export class DbosSuspensionRecheck
  implements SuspensionRecheck, WorkflowModule
{
  private readonly flows: ReadonlyMap<string, ConnectFlow>;
  private readonly connections: ConnectionRepository;
  private readonly listeners: readonly ConnectListener[];
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof suspensionRecheckPropsSchema>) {
    const parsed = suspensionRecheckPropsSchema.parse(props);
    this.flows = parsed.flows;
    this.connections = parsed.connections;
    this.listeners = parsed.listeners;
  }

  async due(): Promise<SuspendedInstallation[]> {
    return this.connections.listSuspended({
      providers: [...this.flows.keys()],
      limit: maxConnectionsPerRun,
    });
  }

  async recheck(installation: SuspendedInstallation): Promise<boolean> {
    try {
      return await this.askProvider(installation);
    } catch (error) {
      if (error instanceof InstallationNotFoundError) {
        await this.connections.removeInstallation(installation);
        return false;
      }
      await this.touchOrLog(installation);
      throw error;
    }
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new SuspensionRecheckNotRegisteredError();
    }
    await DBOS.applySchedules([
      {
        scheduleName,
        workflowFn: this.scheduled,
        schedule: '0 */15 * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async () => {
        const due = await DBOS.runStep(() => this.due(), {
          name: 'connectionsSuspendedDue',
        });
        for (const installation of due) {
          const lifted = await DBOS.runStep(
            () => this.recheckOrKeep(installation),
            { name: 'connectionsRecheckSuspension' },
          );
          if (lifted) {
            await this.announce(installation);
          }
        }
      },
      { name: 'connectionsSuspensionRecheck' },
    );
  }

  /** One provider failure leaves that suspension for the next run instead of ending this one. */
  private async recheckOrKeep(
    installation: SuspendedInstallation,
  ): Promise<boolean> {
    try {
      return await this.recheck(installation);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown';
      DBOS.logger.warn(
        `Rechecking the suspension of ${installation.provider} installation ${installation.installationId} failed: ${reason}`,
      );
      return false;
    }
  }

  /** A failed touch is logged so the provider's error, not the database's, reaches the caller. */
  private async touchOrLog(installation: SuspendedInstallation): Promise<void> {
    try {
      await this.connections.touchSuspended(installation);
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown';
      DBOS.logger.warn(
        `Moving ${installation.provider} installation ${installation.installationId} to the back of the recheck failed: ${reason}`,
      );
    }
  }

  private async askProvider(
    installation: SuspendedInstallation,
  ): Promise<boolean> {
    const { provider, installationId } = installation;
    const flow = this.flows.get(provider);
    if (flow === undefined) {
      return false;
    }
    if (await this.suspendedAtProvider({ flow, installationId, provider })) {
      return false;
    }

    const current = await flow.getInstallation({ installationId });
    const refreshed = await this.connections.refreshOwned({
      provider,
      installation: current,
    });
    if (!refreshed || current.suspended) {
      return false;
    }
    return !(await this.suspendedAtProvider({
      flow,
      installationId,
      provider,
    }));
  }

  /** Asks the provider, and records the suspension when it reports one. */
  private async suspendedAtProvider(props: {
    flow: ConnectFlow;
    provider: string;
    installationId: string;
  }): Promise<boolean> {
    const { flow, provider, installationId } = props;
    if (!(await flow.isInstallationSuspended({ installationId }))) {
      return false;
    }
    await this.connections.setSuspended({
      provider,
      installationId,
      suspended: true,
    });
    return true;
  }

  /** Each listener's failure is logged and never stops another: the connection is readable again, and the next scheduled read catches up. */
  private async announce(installation: SuspendedInstallation): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.reinstated(installation);
      } catch (error) {
        const reason = error instanceof Error ? error.name : 'unknown';
        DBOS.logger.warn(
          `Starting a read after reinstating ${installation.provider} installation ${installation.installationId} failed: ${reason}`,
        );
      }
    }
  }
}
