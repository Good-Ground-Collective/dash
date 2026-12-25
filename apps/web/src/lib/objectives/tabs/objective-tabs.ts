import { z } from 'zod';
import { ObjectiveTabKeys } from '#lib/objectives/tabs/objective-tab-keys.ts';
import type {
  ObjectiveTabAddress,
  ObjectiveTabKey,
  ObjectiveTabLink,
} from '#lib/objectives/tabs/objective-tab-types.ts';
import { ObjectiveTabWording } from '#lib/objectives/tabs/objective-tab-wording.ts';

/** The Objective page's tabs, named by its `tab` query value so each has its own link. */
export class ObjectiveTabs {
  static readonly KEYS = ObjectiveTabKeys.ALL;
  static readonly PARAM = 'tab';

  private static readonly TAB_PARAM = z
    .enum(ObjectiveTabs.KEYS)
    .catch('overview');

  /** The tab the address asks for, or Overview when it names none or an unknown one. */
  static of(url: ObjectiveTabAddress): ObjectiveTabKey {
    return ObjectiveTabs.TAB_PARAM.parse(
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
    return ObjectiveTabs.KEYS.map((key) => ({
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

  /**
   * The address's query on `tab`, less the form action a post without JavaScript leaves there
   * and, off Work, the open research box.
   */
  private static query(props: {
    url: ObjectiveTabAddress;
    tab: ObjectiveTabKey;
  }): string {
    const params = new URLSearchParams(
      [...props.url.searchParams].filter(
        ([name]) =>
          !name.startsWith('/') && (name !== 'ask' || props.tab === 'work'),
      ),
    );
    params.set(ObjectiveTabs.PARAM, props.tab);
    return params.toString();
  }
}
