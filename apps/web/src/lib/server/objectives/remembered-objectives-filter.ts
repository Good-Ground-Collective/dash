import {
  redirect,
  type RequestEvent,
  type ServerLoadEvent,
} from '@sveltejs/kit';
import { z } from 'zod';
import { HttpObjectives } from '#lib/api/objectives.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { rememberedFilterField } from '#lib/objectives/remembered-filter/remembered-filter-field.ts';
import { ObjectivesFilterQuery } from '#lib/objectives/remembered-filter/objectives-filter-query.ts';

const searchSchema = z.string().catch('');

export const rememberedObjectivesFilterPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type RememberedObjectivesFilterProps = z.input<
  typeof rememberedObjectivesFilterPropsSchema
>;

export type RememberedFilterLoadEvent = Pick<ServerLoadEvent, 'fetch' | 'url'>;

export type RememberedFilterSaveEvent = Pick<RequestEvent, 'fetch' | 'request'>;

/**
 * The filter `/objectives` opens on. A URL that names a filter always wins, so links show what they say; a bare `/objectives` opens on the filter the person last chose, on any device. A failed read or save never fails the page.
 */
export interface RememberedObjectivesFilter {
  /** Sends a bare `/objectives` to the remembered filter's URL, when the person has one. */
  readonly applyTo: (event: RememberedFilterLoadEvent) => Promise<void>;
  /** The page's `?/filter` form action: saves the filter in the posted query string as the one to open on next time. */
  readonly save: (
    event: RememberedFilterSaveEvent,
  ) => Promise<Record<string, never>>;
}

export class MissionControlRememberedObjectivesFilter implements RememberedObjectivesFilter {
  private readonly apiBaseUrl: string;

  constructor(props: RememberedObjectivesFilterProps) {
    this.apiBaseUrl =
      rememberedObjectivesFilterPropsSchema.parse(props).apiBaseUrl;
  }

  readonly applyTo = async (
    event: RememberedFilterLoadEvent,
  ): Promise<void> => {
    if (
      new ObjectivesFilterQuery({ searchParams: event.url.searchParams }).chosen
    ) {
      return;
    }

    const search = await this.remembered(event);
    if (search !== '') {
      redirect(303, `${event.url.pathname}?${search}`);
    }
  };

  readonly save = async (
    event: RememberedFilterSaveEvent,
  ): Promise<Record<string, never>> => {
    const posted = (await event.request.formData()).get(rememberedFilterField);
    const query = new ObjectivesFilterQuery({
      searchParams: new URLSearchParams(searchSchema.parse(posted)),
    });
    if (!query.chosen) return {};

    try {
      await this.client(event).saveFilter({ filter: query.filter });
    } catch (error) {
      console.warn(
        `Mission Control did not save the objectives filter: ${String(error)}`,
      );
    }
    return {};
  };

  private async remembered(event: RememberedFilterLoadEvent): Promise<string> {
    try {
      return ObjectivesFilterQuery.searchFor(await this.client(event).filter());
    } catch (error) {
      console.warn(
        `Mission Control did not send the saved objectives filter: ${String(error)}`,
      );
      return '';
    }
  }

  private client(event: Pick<RequestEvent, 'fetch'>): HttpObjectives {
    return new HttpObjectives({ baseUrl: this.apiBaseUrl, fetch: event.fetch });
  }
}
