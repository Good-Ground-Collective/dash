import { z } from 'zod';
import {
  dueParam,
  type FacetOption,
  type ObjectiveFacets,
  priorityParam,
  sourceParam,
} from '#lib/objectives/facets/objective-facets.ts';
import {
  type ObjectiveFilter,
  showParam,
} from '#lib/objectives/objective-filter.ts';

/** The page's URL, or the read-only one `page.url` gives in the browser. */
interface TokenUrl {
  pathname: string;
  searchParams: Pick<URLSearchParams, 'toString'>;
}

export const objectiveFilterTokensPropsSchema = z.object({
  url: z.custom<TokenUrl>(),
  filter: z.custom<ObjectiveFilter>(),
  facets: z.custom<ObjectiveFacets>(),
  remembers: z
    .boolean()
    .default(false)
    .describe(
      'Whether the page opens on the filter last chosen. Clear then keeps an empty `show` param, so the cleared choice is remembered instead of the saved filter coming back.',
    ),
});

export type ObjectiveFilterTokensProps = z.input<
  typeof objectiveFilterTokensPropsSchema
>;

/** One checkbox group in the Filter popover. */
export interface FilterSection {
  name: string;
  label: string;
  options: FacetOption[];
}

/** One active choice, shown after the Filter button. */
export interface FilterToken {
  key: string;
  /** “Priority: P1”. */
  text: string;
  /** “Remove Priority P1”. */
  removeLabel: string;
  /** The same page with this choice switched off. */
  href: string;
}

const showLabels = { parked: 'Parked', done: 'Done' } as const;

const filterParams = [showParam, sourceParam, priorityParam, dueParam];

/** The one Filter control's view of the filters: its checkbox groups, a token per active choice, and the link that clears them all. The URL stays the only state. */
export class ObjectiveFilterTokens {
  readonly sections: FilterSection[];
  private readonly url: TokenUrl;
  private readonly remembers: boolean;

  constructor(props: ObjectiveFilterTokensProps) {
    const parsed = objectiveFilterTokensPropsSchema.parse(props);
    this.url = parsed.url;
    this.remembers = parsed.remembers;
    this.sections = [
      {
        name: 'show',
        label: 'Show',
        options: parsed.filter.options.map((option) => ({
          value: option.status,
          label: showLabels[option.status],
          href: option.href,
          shown: option.shown,
        })),
      },
      ...parsed.facets.groups.map((group) => ({
        name: group.name,
        label: group.label,
        options: group.options,
      })),
    ];
  }

  get tokens(): FilterToken[] {
    return this.sections.flatMap((section) =>
      section.options
        .filter((option) => option.shown)
        .map((option) => ({
          key: `${section.name}:${option.value}`,
          text: `${section.label}: ${option.label}`,
          removeLabel: `Remove ${section.label} ${option.label}`,
          href: option.href,
        })),
    );
  }

  get count(): number {
    return this.tokens.length;
  }

  /** The same page with every filter off, keeping the rest of the query. */
  get clearHref(): string {
    const query = new URLSearchParams(this.url.searchParams.toString());
    for (const param of filterParams) query.delete(param);
    if (this.remembers) query.set(showParam, '');
    const search = query.toString();
    return search === '' ? this.url.pathname : `${this.url.pathname}?${search}`;
  }
}
