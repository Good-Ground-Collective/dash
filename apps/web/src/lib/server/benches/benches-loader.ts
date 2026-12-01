import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
import { type BenchReads, HttpBenches } from '#lib/api/benches/http-benches.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type {
  BenchOverview,
  BenchOverviewsState,
} from '#lib/benches/bench-overview.ts';
import { LatestBenchSample } from '#lib/benches/latest-bench-sample.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import { MissionControlBenchSettingsLoader } from '#lib/server/benches/bench-settings-loader.ts';

export const benchesLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type BenchesLoaderProps = z.input<typeof benchesLoaderPropsSchema>;

export interface BenchesPageData {
  benches: BenchOverviewsState;
}

export type BenchPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params'>;

export interface BenchPageData {
  benchId: string;
  benches: BenchOverviewsState;
  /** What the bench watches. `null` when Mission Control didn't send it. */
  settings: BenchSettings | null;
}

/** Reads the benches for the Benches pages. A failed read never fails the page. */
export interface BenchesLoader {
  /** `/benches`, for a signed-in person. */
  readonly page: (event: AuthPageLoadEvent) => Promise<BenchesPageData>;
  /** `/benches/[id]`, for a signed-in person. Answers 404 for a bench that isn't theirs. */
  readonly bench: (event: BenchPageEvent) => Promise<BenchPageData>;
}

export class MissionControlBenchesLoader implements BenchesLoader {
  private readonly apiBaseUrl: string;

  constructor(props: BenchesLoaderProps) {
    this.apiBaseUrl = benchesLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly page = async (
    event: AuthPageLoadEvent,
  ): Promise<BenchesPageData> => {
    await this.signedIn(event);
    return { benches: await this.overviews(event) };
  };

  readonly bench = async (event: BenchPageEvent): Promise<BenchPageData> => {
    await this.signedIn(event);
    const benches = await this.overviews(event);
    const benchId = event.params['id'];
    if (benchId === undefined)
      error(404, 'That bench isn’t yours, or it’s gone.');
    if (
      benches.status === 'loaded' &&
      !benches.benches.some((bench) => bench.state.benchId === benchId)
    ) {
      error(404, 'That bench isn’t yours, or it’s gone.');
    }

    const settings = await new MissionControlBenchSettingsLoader({
      apiBaseUrl: this.apiBaseUrl,
    }).read(event);
    return {
      benchId,
      benches:
        benches.status === 'loaded'
          ? {
              status: 'loaded',
              benches: benches.benches.filter(
                (bench) => bench.state.benchId === benchId,
              ),
            }
          : benches,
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

  private async overviews(
    event: AuthPageLoadEvent,
  ): Promise<BenchOverviewsState> {
    const reads: BenchReads = new HttpBenches({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      const states = await reads.list();
      const benches: BenchOverview[] = await Promise.all(
        states.map(async (state) => ({
          state,
          latest: await LatestBenchSample.read({
            reads,
            benchId: state.benchId,
          }),
        })),
      );
      return { status: 'loaded', benches };
    } catch (failure) {
      console.warn(`Mission Control did not list benches: ${String(failure)}`);
      return { status: 'failed' };
    }
  }
}
