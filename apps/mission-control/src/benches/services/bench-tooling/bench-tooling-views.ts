import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type {
  BenchTool,
  BenchTooling,
} from '#src/benches/contracts/bench-tooling.ts';
import { HarnessVersions } from '#src/benches/definitions/harness-versions/harness-versions.ts';
import {
  benchDaemonToolId,
  benchToolingReleases,
} from '#src/benches/definitions/bench-tooling-releases/bench-tooling-releases.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { HarnessLatestVersions as LatestReleaseVersions } from '#src/benches/services/harness-latest-versions/harness-latest-versions.ts';

const ownedBenchToolingPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listOwnedBy'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  versions: z
    .custom<LatestReleaseVersions>()
    .describe(
      'The latest daemon and plugin versions, keyed by the ids in the bench tooling releases.',
    ),
});

export interface BenchToolingViews {
  /** The bench's daemon and tracked plugins against their latest versions. Rejects with `BenchNotFoundError` for an unknown bench and for one the person doesn't own. */
  view(props: { ownerUserId: string; benchId: string }): Promise<BenchTooling>;
}

/** The tooling of the benches a person owns: what each one reported installing, against what is published. */
export class OwnedBenchToolingViews implements BenchToolingViews {
  private readonly principals: Pick<ServicePrincipalRepository, 'listOwnedBy'>;
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly versions: LatestReleaseVersions;

  constructor(props: z.input<typeof ownedBenchToolingPropsSchema>) {
    const parsed = ownedBenchToolingPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.states = parsed.states;
    this.versions = parsed.versions;
  }

  async view(props: {
    ownerUserId: string;
    benchId: string;
  }): Promise<BenchTooling> {
    const owned = await this.principals.listOwnedBy({
      ownerUserId: props.ownerUserId,
    });
    if (!owned.some((principal) => principal.benchId === props.benchId)) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }

    const [state, latest] = await Promise.all([
      this.states.find({ benchId: props.benchId }),
      this.versions.latest(),
    ]);
    const info = state?.info ?? null;
    const reported = new Map(
      (info?.plugins ?? []).map((plugin) => [plugin.id, plugin.version]),
    );

    const daemon = OwnedBenchToolingViews.tool({
      id: benchDaemonToolId,
      installed: info?.daemonVersion ?? null,
      latest: latest[benchDaemonToolId] ?? null,
    });
    const plugins = [...benchToolingReleases.keys()]
      .filter((id) => id !== benchDaemonToolId)
      .map((id) =>
        OwnedBenchToolingViews.tool({
          id,
          installed: reported.get(id) ?? null,
          latest: latest[id] ?? null,
        }),
      );

    return {
      benchId: props.benchId,
      behind: OwnedBenchToolingViews.behindOverall([daemon, ...plugins]),
      daemon,
      plugins,
      dashHooksVersion: info?.dashHooksVersion ?? null,
    };
  }

  private static tool(props: {
    id: string;
    installed: string | null;
    latest: string | null;
  }): BenchTool {
    return {
      id: props.id,
      installedVersion: props.installed,
      latestVersion: props.latest,
      behind:
        props.installed === null || props.latest === null
          ? null
          : HarnessVersions.isBehind({
              installed: props.installed,
              latest: props.latest,
            }),
    };
  }

  private static behindOverall(tools: BenchTool[]): boolean | null {
    if (tools.some((tool) => tool.behind === true)) {
      return true;
    }
    return tools.some((tool) => tool.behind === false) ? false : null;
  }
}
