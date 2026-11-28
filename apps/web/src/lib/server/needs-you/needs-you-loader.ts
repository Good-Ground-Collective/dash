import type { ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpNeedsYou } from '#lib/needs-you/http-needs-you.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';

export const needsYouLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type NeedsYouLoaderProps = z.input<typeof needsYouLoaderPropsSchema>;

export type NeedsYouLoadEvent = Pick<ServerLoadEvent, 'fetch'>;

/** Reads what is waiting on the viewer for the shell. A failed read never fails the page. */
export interface NeedsYouLoader {
  readonly read: (event: NeedsYouLoadEvent) => Promise<NeedsYouItem[]>;
}

/** Lists the open items, each carrying where its agent runs. */
export class MissionControlNeedsYouLoader implements NeedsYouLoader {
  private readonly apiBaseUrl: string;

  constructor(props: NeedsYouLoaderProps) {
    this.apiBaseUrl = needsYouLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (event: NeedsYouLoadEvent): Promise<NeedsYouItem[]> => {
    const reads = new HttpNeedsYou({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      return await reads.listOpen();
    } catch (error) {
      if (error instanceof MissionControlError && error.status === 401) {
        return [];
      }
      console.warn(
        `Mission Control did not list what needs the viewer: ${String(error)}`,
      );
      return [];
    }
  };
}
