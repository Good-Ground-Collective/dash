import { z } from 'zod';
import type { ObjectivesFilter } from '#lib/api/objectives-contracts.ts';
import { dueBuckets } from '#lib/objectives/facets/due-buckets.ts';
import {
  dueParam,
  priorityFacetValues,
  priorityParam,
  sourceParam,
} from '#lib/objectives/facets/objective-facets.ts';
import { showParam } from '#lib/objectives/objective-filter.ts';

const closedStatuses = ['parked', 'done'] as const;

export const objectivesFilterQueryPropsSchema = z.object({
  searchParams: z.custom<Pick<URLSearchParams, 'get' | 'has'>>(),
});

export type ObjectivesFilterQueryProps = z.input<
  typeof objectivesFilterQueryPropsSchema
>;

/**
 * The /objectives filter as its URL spells it: `?show=`, `?priority=`, `?due=` and `?source=`, each a comma list.
 * A URL that names any of those params has chosen a filter, even an empty one such as `?show=`, so clearing every chip is a choice a remembered filter must not undo.
 */
export class ObjectivesFilterQuery {
  private readonly searchParams: Pick<URLSearchParams, 'get' | 'has'>;

  constructor(props: ObjectivesFilterQueryProps) {
    this.searchParams =
      objectivesFilterQueryPropsSchema.parse(props).searchParams;
  }

  get chosen(): boolean {
    return [showParam, priorityParam, dueParam, sourceParam].some((param) =>
      this.searchParams.has(param),
    );
  }

  /** What the URL asks for, with values the page doesn't know dropped. */
  get filter(): ObjectivesFilter {
    return {
      show: this.known(showParam, closedStatuses),
      priority: this.known(priorityParam, priorityFacetValues),
      due: this.known(dueParam, dueBuckets),
      source: [...new Set(this.listOf(sourceParam).filter(Boolean))].sort(),
    };
  }

  private known<T extends string>(param: string, allowed: readonly T[]): T[] {
    const named = this.listOf(param);
    return allowed.filter((value) => named.includes(value));
  }

  private listOf(param: string): string[] {
    return (this.searchParams.get(param) ?? '')
      .split(',')
      .map((part) => part.trim());
  }

  /** The query string that makes `/objectives` show `filter`, empty when it narrows nothing. */
  static searchFor(filter: ObjectivesFilter): string {
    const query = new URLSearchParams();
    const params = [
      [showParam, filter.show],
      [priorityParam, filter.priority],
      [dueParam, filter.due],
      [sourceParam, filter.source],
    ] as const;
    for (const [param, values] of params) {
      if (values.length > 0) query.set(param, values.join(','));
    }
    return query.toString();
  }
}
