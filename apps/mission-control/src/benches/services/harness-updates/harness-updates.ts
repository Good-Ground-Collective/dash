import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type {
  BenchCommandRecord,
  BenchHarnessMatrix,
} from '#src/benches/contracts/bench-command.ts';
import { benchCommandAbandonedAfterMilliseconds } from '#src/benches/definitions/bench-command-statuses/bench-command-statuses.ts';
import { benchHarnessReleases } from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';
import { benchUpdateActions } from '#src/benches/definitions/bench-update-actions/bench-update-actions.ts';
import { HarnessVersions } from '#src/benches/definitions/harness-versions/harness-versions.ts';
import {
  BenchHarnessNotUpdatableError,
  BenchHarnessUpdateNotGrantedError,
  BenchNotFoundError,
} from '#src/benches/errors.ts';
import type { BenchCommandRepository } from '#src/benches/repositories/bench-commands/bench-command-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { HarnessLatestVersions } from '#src/benches/services/harness-latest-versions/harness-latest-versions.ts';

const ownedHarnessUpdatesPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  commands: z.custom<BenchCommandRepository>(),
  versions: z.custom<HarnessLatestVersions>(),
  now: z
    .custom<() => Date>((value) => value instanceof Function)
    .default(() => () => new Date())
    .describe(
      'The clock requests are stamped with and the abandoned-update cutoff is measured on, set by tests.',
    ),
});

export interface HarnessUpdates {
  /** Each harness the bench reported, with how it compares to its latest release and how the last update asked for went. Rejects with `BenchNotFoundError` for an unknown bench and for another workspace's. */
  matrix(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<BenchHarnessMatrix>;
  /** Records an update of one harness for the bench's daemon to fetch and answers it. Rejects with `BenchNotFoundError` as `matrix` does, with `BenchHarnessUpdateNotGrantedError` when the bench was not paired with the harness update permission, and with `BenchHarnessNotUpdatableError` for a harness the bench did not report or Dash does not track. The `bench-daemon` and `claude-plugins` actions need no reported harness. */
  request(props: {
    workspaceId: string;
    requestedByUserId: string;
    benchId: string;
    harnessId: string;
  }): Promise<BenchCommandRecord>;
}

/** Harness updates for the benches of a workspace, which any member may ask for. A bench's permission is the scope its account was paired with, so a bench without it is refused here, before anything is recorded for it. */
export class OwnedHarnessUpdates implements HarnessUpdates {
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly commands: BenchCommandRepository;
  private readonly versions: HarnessLatestVersions;
  private readonly now: () => Date;

  constructor(props: z.input<typeof ownedHarnessUpdatesPropsSchema>) {
    const parsed = ownedHarnessUpdatesPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.states = parsed.states;
    this.commands = parsed.commands;
    this.versions = parsed.versions;
    this.now = parsed.now;
  }

  async matrix(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<BenchHarnessMatrix> {
    const bench = await this.benchIn(props);
    const [installed, latest, commands] = await Promise.all([
      this.installedHarnesses(props),
      this.versions.latest(),
      this.commands.latestPerHarness({
        workspaceId: props.workspaceId,
        principalId: bench.id,
      }),
    ]);

    return {
      benchId: props.benchId,
      canUpdate: OwnedHarnessUpdates.canUpdate(bench),
      harnesses: installed.map((harness) => {
        const latestVersion = latest[harness.id] ?? null;
        return {
          id: harness.id,
          installedVersion: harness.version,
          latestVersion,
          behind:
            latestVersion === null
              ? null
              : HarnessVersions.isBehind({
                  installed: harness.version,
                  latest: latestVersion,
                }),
          updatable: benchHarnessReleases.has(harness.id),
          latestCommand:
            commands.find((command) => command.harnessId === harness.id) ??
            null,
        };
      }),
      actions: [...benchUpdateActions].map((id) => ({
        id,
        latestCommand:
          commands.find((command) => command.harnessId === id) ?? null,
      })),
    };
  }

  async request(props: {
    workspaceId: string;
    requestedByUserId: string;
    benchId: string;
    harnessId: string;
  }): Promise<BenchCommandRecord> {
    const bench = await this.benchIn(props);
    if (!OwnedHarnessUpdates.canUpdate(bench)) {
      throw new BenchHarnessUpdateNotGrantedError({ named: props.benchId });
    }

    if (!(await this.canRequest(props))) {
      throw new BenchHarnessNotUpdatableError({
        harnessId: props.harnessId,
        named: props.benchId,
      });
    }

    const requestedAt = this.now();
    return this.commands.request({
      workspaceId: props.workspaceId,
      principalId: bench.id,
      harnessId: props.harnessId,
      requestedByUserId: props.requestedByUserId,
      requestedAt,
      abandonedBefore: new Date(
        requestedAt.getTime() - benchCommandAbandonedAfterMilliseconds,
      ),
    });
  }

  private async canRequest(props: {
    workspaceId: string;
    benchId: string;
    harnessId: string;
  }): Promise<boolean> {
    if (benchUpdateActions.has(props.harnessId)) {
      return true;
    }
    const installed = await this.installedHarnesses(props);
    return (
      benchHarnessReleases.has(props.harnessId) &&
      installed.some((harness) => harness.id === props.harnessId)
    );
  }

  private async installedHarnesses(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<{ id: string; version: string }[]> {
    const state = await this.states.find({
      workspaceId: props.workspaceId,
      benchId: props.benchId,
    });
    return state?.harnesses?.harnesses ?? [];
  }

  private async benchIn(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal> {
    const principals = await this.principals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    const bench = principals.find(
      (principal) => principal.benchId === props.benchId,
    );
    if (bench === undefined) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }
    return bench;
  }

  private static canUpdate(bench: ServicePrincipal): boolean {
    return bench.scopes.includes('bench:harness-update');
  }
}
