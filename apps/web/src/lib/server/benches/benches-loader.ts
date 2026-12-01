import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { BenchState } from '#lib/api/benches/bench-state-contracts.ts';
import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
import type { BenchHarnessMatrix } from '#lib/api/benches/harness-updates-contracts.ts';
import { type BenchReads, HttpBenches } from '#lib/api/benches/http-benches.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type {
  BenchOverview,
  BenchOverviewsState,
} from '#lib/benches/bench-overview.ts';
import { BenchSamplingIntervals } from '#lib/benches/freshness/bench-sampling-intervals.ts';
import type { BenchSettingsState } from '#lib/benches/bench-settings-view.ts';
import { LatestBenchSample } from '#lib/benches/latest-bench-sample.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import { MissionControlBenchSettingsLoader } from '#lib/server/benches/bench-settings-loader.ts';
import {
  type HarnessUpdatesReader,
  MissionControlHarnessUpdatesReader,
} from '#lib/server/benches/harness-updates-reader.ts';

const notYours = 'That bench isn’t yours, or it’s gone.';

export const benchesLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchesLoaderProps = z.input<typeof benchesLoaderPropsSchema>;

export interface BenchesPageData {
  benches: BenchOverviewsState;
  /** Each bench's harnesses with their latest versions and updates, by bench id. A bench Mission Control didn't send them for has none. */
  harnessUpdates: Record<string, BenchHarnessMatrix>;
}

export type BenchPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params'>;

export interface BenchPageData {
  benchId: string;
  benches: BenchOverviewsState;
  harnessUpdates: Record<string, BenchHarnessMatrix>;
  /** What the bench watches. `null` when Mission Control didn't send it. */
  settings: BenchSettings | null;
}

/** Reads the benches for the Benches pages. A failed read never fails the page. */
export interface BenchesLoader {
  /** `/benches`, for a signed-in person. */
  readonly page: (event: AuthPageLoadEvent) => Promise<BenchesPageData>;
  /** `/benches/[id]`, for a signed-in person. Answers 404 for a bench that isn't theirs. */
  readonly bench: (event: BenchPageEvent) => Promise<BenchPageData>;
  /** The benches for a page that already knows the person is signed in, such as Home. */
  readonly read: (event: AuthPageLoadEvent) => Promise<BenchOverviewsState>;
}

export class MissionControlBenchesLoader implements BenchesLoader {
  private readonly apiBaseUrl: string;
  private readonly harnessUpdates: HarnessUpdatesReader;

  constructor(props: BenchesLoaderProps) {
    this.apiBaseUrl = benchesLoaderPropsSchema.parse(props).apiBaseUrl;
    this.harnessUpdates = new MissionControlHarnessUpdatesReader({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly page = async (
    event: AuthPageLoadEvent,
  ): Promise<BenchesPageData> => {
    await this.signedIn(event);
    const benches = await this.overviews(event);
    return {
      benches,
      harnessUpdates: await this.harnessUpdates.read({
        fetch: event.fetch,
        benchIds:
          benches.status === 'loaded'
            ? benches.benches.map(({ state }) => state.benchId)
            : [],
      }),
    };
  };

  readonly read = (event: AuthPageLoadEvent): Promise<BenchOverviewsState> =>
    this.overviews(event);

  readonly bench = async (event: BenchPageEvent): Promise<BenchPageData> => {
    await this.signedIn(event);
    const benchId = event.params['id'];
    if (benchId === undefined) error(404, notYours);

    const reads = this.reads(event);
    const [listed, settings] = await Promise.all([
      this.list(reads),
      this.settings(event),
    ]);
    const samplingIntervalSeconds =
      BenchSamplingIntervals.of(settings).get(benchId) ?? null;
    let benches: BenchOverviewsState = { status: 'failed' };
    if (listed !== null) {
      const state = listed.find((candidate) => candidate.benchId === benchId);
      if (state === undefined) error(404, notYours);
      benches = {
        status: 'loaded',
        benches: [
          {
            state,
            latest: await LatestBenchSample.read({
              reads,
              benchId,
              samplingIntervalSeconds,
            }),
            samplingIntervalSeconds,
          },
        ],
      };
    }

    return {
      benchId,
      benches,
      harnessUpdates:
        benches.status === 'loaded'
          ? await this.harnessUpdates.read({
              fetch: event.fetch,
              benchIds: [benchId],
            })
          : {},
      settings:
        settings.status === 'loaded'
          ? (settings.benches.find((bench) => bench.benchId === benchId) ??
            null)
          : null,
    };
  };

  private async signedIn(event: AuthPageLoadEvent): Promise<void> {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
  }

  private settings(event: AuthPageLoadEvent): Promise<BenchSettingsState> {
    return new MissionControlBenchSettingsLoader({
      apiBaseUrl: this.apiBaseUrl,
    }).read(event);
  }

  private reads(event: AuthPageLoadEvent): BenchReads {
    return new HttpBenches({ baseUrl: this.apiBaseUrl, fetch: event.fetch });
  }

  /** `null` when Mission Control could not list the benches. */
  private async list(reads: BenchReads): Promise<BenchState[] | null> {
    try {
      return await reads.list();
    } catch (failure) {
      console.warn(`Mission Control did not list benches: ${String(failure)}`);
      return null;
    }
  }

  private async overviews(
    event: AuthPageLoadEvent,
  ): Promise<BenchOverviewsState> {
    const reads = this.reads(event);
    const [states, settings] = await Promise.all([
      this.list(reads),
      this.settings(event),
    ]);
    if (states === null) return { status: 'failed' };
    const samplingIntervals = BenchSamplingIntervals.of(settings);
    const benches: BenchOverview[] = await Promise.all(
      states.map(async (state) => {
        const samplingIntervalSeconds =
          samplingIntervals.get(state.benchId) ?? null;
        return {
          state,
          latest: await LatestBenchSample.read({
            reads,
            benchId: state.benchId,
            samplingIntervalSeconds,
          }),
          samplingIntervalSeconds,
        };
      }),
    );
    return { status: 'loaded', benches };
  }
}
