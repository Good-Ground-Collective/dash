import { z } from 'zod';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import {
  type DueBucket,
  DueBuckets,
  dueBuckets,
} from '#lib/objectives/facets/due-buckets.ts';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';

export const sourceParam = 'source';
export const priorityParam = 'priority';
export const dueParam = 'due';

export const priorityFacetValues = ['P1', 'P2', 'P3', 'none'] as const;

type PriorityFacetValue = (typeof priorityFacetValues)[number];

type FacetName = 'source' | 'priority' | 'due';

/** The page's URL, or the read-only one `page.url` gives in the browser. */
interface FacetUrl {
  pathname: string;
  searchParams: Pick<URLSearchParams, 'get' | 'toString'>;
}

export const objectiveFacetsPropsSchema = z.object({
  url: z.custom<FacetUrl>(),
  providers: z
    .array(z.string())
    .describe('Every tracker the feed has, whatever the facets hide.'),
  timeZone: z
    .string()
    .describe('The viewer’s IANA zone, which decides what is overdue.'),
  now: z.date(),
  remembers: z
    .boolean()
    .default(false)
    .describe(
      'Whether the page opens on the filter last chosen. Turning a facet’s last value off then keeps its empty param in the link, so the empty choice is remembered too.',
    ),
});

export type ObjectiveFacetsProps = z.input<typeof objectiveFacetsPropsSchema>;

/** One value a person can switch on in a facet. */
export interface FacetOption {
  value: string;
  label: string;
  /** The same page with this value toggled, keeping the rest of the query. */
  href: string;
  shown: boolean;
}

export interface FacetGroup {
  name: FacetName;
  label: string;
  options: FacetOption[];
}

const priorityLabels = {
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
  none: 'No priority',
} satisfies Record<PriorityFacetValue, string>;

const dueLabels = {
  overdue: 'Overdue',
  week: 'This week',
  later: 'Later',
  none: 'No date',
} satisfies Record<DueBucket, string>;

type Objective = InitiativeObjective | EpicObjective;

/**
 * Narrows the objectives page by source, priority and due date. Each facet takes several values, joined with commas in its query parameter; a row matches a facet when it has any of its values, and must match every facet in use. Unknown values are ignored.
 * The source facet only exists while the feed has more than one tracker, so a lone tracker never shows a one-option filter and a stale `?source=` can't hide everything.
 */
export class ObjectiveFacets {
  readonly sources: readonly string[];
  readonly priorities: readonly PriorityFacetValue[];
  readonly dues: readonly DueBucket[];
  private readonly url: FacetUrl;
  private readonly providers: readonly string[];
  private readonly today: string;
  private readonly remembers: boolean;

  constructor(props: ObjectiveFacetsProps) {
    const parsed = objectiveFacetsPropsSchema.parse(props);
    this.url = parsed.url;
    this.remembers = parsed.remembers;
    this.providers = [...new Set(parsed.providers)].sort();
    this.today = DueBuckets.today({
      now: parsed.now,
      timeZone: parsed.timeZone,
    });
    this.sources = this.hasSourceFacet
      ? ObjectiveFacets.values(
          this.url.searchParams.get(sourceParam),
          this.providers,
        )
      : [];
    this.priorities = ObjectiveFacets.values(
      this.url.searchParams.get(priorityParam),
      priorityFacetValues,
    );
    this.dues = ObjectiveFacets.values(
      this.url.searchParams.get(dueParam),
      dueBuckets,
    );
  }

  get hasSourceFacet(): boolean {
    return this.providers.length > 1;
  }

  get inUse(): boolean {
    return (
      this.sources.length > 0 ||
      this.priorities.length > 0 ||
      this.dues.length > 0
    );
  }

  /** Each facet in use as the notice names it: “Priority: P1, P2”. */
  get activeLabels(): string[] {
    return this.groups.flatMap((group) => {
      const on = group.options.filter((option) => option.shown);
      return on.length === 0
        ? []
        : [`${group.label}: ${on.map((option) => option.label).join(', ')}`];
    });
  }

  get groups(): FacetGroup[] {
    const groups: FacetGroup[] = [];
    if (this.hasSourceFacet) {
      groups.push(
        this.group({
          name: 'source',
          label: 'Source',
          param: sourceParam,
          order: this.providers,
          selected: this.sources,
          labels: Object.fromEntries(
            this.providers.map((provider) => [
              provider,
              ObjectiveSources.label(provider),
            ]),
          ),
        }),
      );
    }
    groups.push(
      this.group({
        name: 'priority',
        label: 'Priority',
        param: priorityParam,
        order: priorityFacetValues,
        selected: this.priorities,
        labels: priorityLabels,
      }),
      this.group({
        name: 'due',
        label: 'Due',
        param: dueParam,
        order: dueBuckets,
        selected: this.dues,
        labels: dueLabels,
      }),
    );
    return groups;
  }

  /** The initiatives that match, each with only its matching epics. An initiative stays when it matches itself or any of its epics does. */
  apply(initiatives: readonly InitiativeObjective[]): InitiativeObjective[] {
    if (!this.inUse) return [...initiatives];
    return initiatives.flatMap((initiative) => {
      const epics = initiative.epics.filter((epic) => this.matches(epic));
      return this.matches(initiative) || epics.length > 0
        ? [{ ...initiative, epics }]
        : [];
    });
  }

  private matches(objective: Objective): boolean {
    const sourceMatches =
      this.sources.length === 0 || this.sources.includes(objective.provider);
    const priorityMatches =
      this.priorities.length === 0 ||
      this.priorities.includes(objective.priority?.value ?? 'none');
    const dueMatches =
      this.dues.length === 0 ||
      this.dues.includes(
        DueBuckets.of({
          dueDate: objective.dueDate?.value ?? null,
          today: this.today,
        }),
      );
    return sourceMatches && priorityMatches && dueMatches;
  }

  private group(props: {
    name: FacetName;
    label: string;
    param: string;
    order: readonly string[];
    selected: readonly string[];
    labels: Readonly<Record<string, string>>;
  }): FacetGroup {
    return {
      name: props.name,
      label: props.label,
      options: props.order.map((value) => {
        const shown = props.selected.includes(value);
        const next = props.order.filter((entry) =>
          entry === value ? !shown : props.selected.includes(entry),
        );
        return {
          value,
          label: props.labels[value] ?? value,
          href: this.hrefFor(props.param, next),
          shown,
        };
      }),
    };
  }

  private hrefFor(param: string, values: readonly string[]): string {
    const query = new URLSearchParams(this.url.searchParams.toString());
    if (values.length === 0 && !this.remembers) query.delete(param);
    else if (values.length === 0) query.set(param, '');
    else query.set(param, values.join(','));
    const search = query.toString();
    return search === '' ? this.url.pathname : `${this.url.pathname}?${search}`;
  }

  private static values<T extends string>(
    param: string | null,
    allowed: readonly T[],
  ): T[] {
    const named = (param ?? '').split(',').map((part) => part.trim());
    return allowed.filter((value) => named.includes(value));
  }
}
