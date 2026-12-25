import { z } from 'zod';
import { ObjectiveTabWording } from '#lib/objectives/tabs/objective-tab-wording.ts';

const keys = ['overview', 'mission', 'work', 'artifacts', 'notes'] as const;

export type ObjectiveTabKey = (typeof keys)[number];

/** One link of the Objective page's tab strip. */
export interface ObjectiveTabLink {
  key: ObjectiveTabKey;
  label: string;
  href: string;
  /** How many items the tab holds, `undefined` when it counts none. */
  count: number | undefined;
  current: boolean;
}

/** The parts of the page's address the tabs read, so the read-only one SvelteKit gives serves. */
export interface ObjectiveTabAddress {
  pathname: string;
  searchParams: Pick<URLSearchParams, 'get' | typeof Symbol.iterator>;
}

export const objectiveTabParamSchema = z.enum(keys).catch('overview');

/** The Objective page's tabs, named by its `tab` query value so each has its own link. */
export class ObjectiveTabs {
  static readonly KEYS = keys;
  static readonly PARAM = 'tab';

  /** The tab the address asks for, or Overview when it names none or an unknown one. */
  static of(url: ObjectiveTabAddress): ObjectiveTabKey {
    return objectiveTabParamSchema.parse(
      url.searchParams.get(ObjectiveTabs.PARAM),
    );
  }

  /** One link per tab, each keeping the address's other choices. */
  static links(props: {
    url: ObjectiveTabAddress;
    counts: Partial<Record<ObjectiveTabKey, number | undefined>>;
  }): ObjectiveTabLink[] {
    const { url, counts } = props;
    const current = ObjectiveTabs.of(url);
    return keys.map((key) => ({
      key,
      label: ObjectiveTabWording.LABELS[key],
      href: `${url.pathname}?${ObjectiveTabs.query({ url, tab: key })}`,
      count: counts[key],
      current: key === current,
    }));
  }

  /** The address a form posts its action to, so the answer lands on the tab it was sent from. */
  static action(props: { url: ObjectiveTabAddress; name: string }): string {
    const { url, name } = props;
    const tab = ObjectiveTabs.of(url);
    return `?${ObjectiveTabs.query({ url, tab })}&/${name}`;
  }

  /** The address's query on `tab`, less the form action a post without JavaScript leaves there. */
  private static query(props: {
    url: ObjectiveTabAddress;
    tab: ObjectiveTabKey;
  }): string {
    const params = new URLSearchParams(
      [...props.url.searchParams].filter(([name]) => !name.startsWith('/')),
    );
    params.set(ObjectiveTabs.PARAM, props.tab);
    return params.toString();
  }
}
