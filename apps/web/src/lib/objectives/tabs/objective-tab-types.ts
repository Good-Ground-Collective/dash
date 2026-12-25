import type { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';

export type ObjectiveTabKey = (typeof ObjectiveTabs.KEYS)[number];

/** One link of the Objective page's tab strip. */
export interface ObjectiveTabLink {
  key: ObjectiveTabKey;
  label: string;
  href: string;
  /** How many items the tab holds, `undefined` when it counts none. */
  count: number | undefined;
  current: boolean;
}

/** The part of an address the tabs read, so SvelteKit's read-only `page.url` can be passed in. */
export interface ObjectiveTabAddress {
  pathname: string;
  searchParams: Pick<URLSearchParams, 'get' | typeof Symbol.iterator>;
}
