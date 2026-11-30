import {
  type FollowableWork,
  type FollowableWorkSearch,
  maxFollowableWorkMatches,
  SiteCredentialsRejectedError,
} from '@dash/integrations-core';

import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { JiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';

export const novaIdea: FollowableWork = {
  key: 'NOVA-1',
  summary: 'Faster onboarding',
  kind: 'idea',
};

export const acmeEpic: FollowableWork = {
  key: 'ACME-7',
  summary: 'Guided setup',
  kind: 'epic',
};

/** Follows in memory, with the same rules as the database: one row for each site and key, kept in the order they were followed. */
export class InMemoryJiraFollowRepository implements JiraFollowRepository {
  readonly rows = new Map<string, FollowableWork[]>();

  async list(props: { connectionId: string }): Promise<FollowableWork[]> {
    return [...(this.rows.get(props.connectionId) ?? [])];
  }

  async keysOf(props: { connectionId: string }): Promise<string[]> {
    return (await this.list(props)).map(({ key }) => key);
  }

  async follow(props: {
    connectionId: string;
    work: FollowableWork;
  }): Promise<void> {
    const held = this.rows.get(props.connectionId) ?? [];
    const at = held.findIndex(({ key }) => key === props.work.key);
    if (at === -1) {
      held.push(props.work);
    } else {
      held[at] = props.work;
    }
    this.rows.set(props.connectionId, held);
  }

  async unfollow(props: {
    connectionId: string;
    key: string;
  }): Promise<boolean> {
    const held = this.rows.get(props.connectionId) ?? [];
    const kept = held.filter(({ key }) => key !== props.key);
    this.rows.set(props.connectionId, kept);
    return kept.length < held.length;
  }
}

/** Answers each search from `works`, matching a key or a word of the summary, and fails with `failure` when one is set. */
export class FakeFollowableWorkSearch implements FollowableWorkSearch {
  works: FollowableWork[] = [novaIdea, acmeEpic];
  failure: Error | null = null;
  readonly searched: {
    site: string;
    email: string;
    token: string;
    text: string;
  }[] = [];

  async find(props: {
    site: string;
    email: string;
    token: string;
    text: string;
  }): Promise<FollowableWork[]> {
    this.searched.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    const text = props.text.toLowerCase();
    return this.works
      .filter(
        ({ key, summary }) =>
          key.toLowerCase() === text || summary.toLowerCase().includes(text),
      )
      .slice(0, maxFollowableWorkMatches);
  }

  static rejected(site: string): SiteCredentialsRejectedError {
    return new SiteCredentialsRejectedError({ provider: 'jira', site });
  }
}

/** Remembers the sites whose follows changed, and fails when told to. */
export class RecordingJiraFollowListener implements JiraFollowListener {
  readonly changed: string[] = [];
  failing = false;

  async followsChanged(props: { connectionId: string }): Promise<void> {
    this.changed.push(props.connectionId);
    if (this.failing) {
      throw new Error('The read could not start');
    }
  }
}
