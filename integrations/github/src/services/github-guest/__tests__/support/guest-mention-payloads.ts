import type { GuestJson } from '#src/__tests__/support/fake-guest-github.ts';

/** What GitHub answers about text in the invented organization `acme-widgets`. */
export class GuestMentionPayloads {
  static person(login: string, type = 'User'): GuestJson {
    return { login, type };
  }

  static searchItem(props: {
    nodeId: string;
    number: number;
    pull?: boolean;
    body?: string | null;
    updatedAt?: string;
  }): GuestJson {
    const item = {
      node_id: props.nodeId,
      number: props.number,
      title: `item ${String(props.number)}`,
      html_url: `https://github.com/acme-widgets/storefront/issues/${String(props.number)}`,
      repository_url: 'https://api.github.com/repos/acme-widgets/storefront',
      user: GuestMentionPayloads.person('grace-example'),
      body: props.body ?? null,
      created_at: '2026-11-29T09:00:00Z',
      updated_at: props.updatedAt ?? '2026-12-01T09:00:00Z',
    };
    return props.pull === true ? { ...item, pull_request: {} } : item;
  }

  /** A full page of search results, each updated at `updatedAt`. They all share `number` when it is given, else count up from 100. */
  static fullPage(
    prefix: string,
    updatedAt: string,
    number?: number,
  ): GuestJson[] {
    return Array.from({ length: 50 }, (_, index) =>
      GuestMentionPayloads.searchItem({
        nodeId: `${prefix}_${String(index)}`,
        number: number ?? 100 + index,
        updatedAt,
      }),
    );
  }

  static search(items: readonly GuestJson[], total = items.length): GuestJson {
    return { total_count: total, items: [...items] };
  }

  static comment(props: {
    nodeId: string;
    body: string;
    createdAt: string;
  }): GuestJson {
    return {
      node_id: props.nodeId,
      html_url: `https://github.com/acme-widgets/storefront/issues/3#${props.nodeId}`,
      user: GuestMentionPayloads.person('grace-example'),
      body: props.body,
      created_at: props.createdAt,
    };
  }

  static review(props: {
    nodeId: string;
    body: string;
    submittedAt: string | null;
  }): GuestJson {
    return {
      node_id: props.nodeId,
      html_url: `https://github.com/acme-widgets/storefront/pull/4#${props.nodeId}`,
      user: GuestMentionPayloads.person('grace-example'),
      body: props.body,
      submitted_at: props.submittedAt,
    };
  }
}
