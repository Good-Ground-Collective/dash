import type {
  FollowableProject,
  FollowableProjectPage,
  FollowableProjects,
} from '@dash/integrations-core';

import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { GithubProjectFollowRepository } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';

export const launchProject: FollowableProject = {
  id: 'PVT_launch',
  number: 1,
  title: 'Launch',
  owner: 'acme',
};

export const archiveProject: FollowableProject = {
  id: 'PVT_archive',
  number: 7,
  title: 'Archive',
  owner: 'acme',
};

/** Follows in memory, with the same rules as the database: one row for each connection and Project, kept in the order they were followed. */
export class InMemoryGithubProjectFollowRepository implements GithubProjectFollowRepository {
  readonly rows = new Map<string, FollowableProject[]>();

  async list(props: { connectionId: string }): Promise<FollowableProject[]> {
    return [...(this.rows.get(props.connectionId) ?? [])];
  }

  async idsOf(props: { connectionId: string }): Promise<string[]> {
    return (await this.list(props)).map(({ id }) => id);
  }

  async follow(props: {
    connectionId: string;
    project: FollowableProject;
  }): Promise<void> {
    const held = this.rows.get(props.connectionId) ?? [];
    const at = held.findIndex(({ id }) => id === props.project.id);
    if (at === -1) {
      held.push(props.project);
    } else {
      held[at] = props.project;
    }
    this.rows.set(props.connectionId, held);
  }

  async unfollow(props: {
    connectionId: string;
    projectId: string;
  }): Promise<boolean> {
    const held = this.rows.get(props.connectionId) ?? [];
    const kept = held.filter(({ id }) => id !== props.projectId);
    this.rows.set(props.connectionId, kept);
    return kept.length < held.length;
  }
}

/**
 * Lists `pages` one after another, each page's cursor being the next page's index, and fails
 * with `failure` when one is set. Remembers what each call was given.
 */
export class FakeFollowableProjects implements FollowableProjects {
  pages: FollowableProject[][] = [[launchProject], [archiveProject]];
  failure: Error | null = null;
  readonly listed: {
    installationId: string;
    account: { login: string; kind: 'organization' | 'user' };
    projectsToken?: string | undefined;
    after?: string | undefined;
  }[] = [];

  async list(props: {
    installationId: string;
    account: { login: string; kind: 'organization' | 'user' };
    projectsToken?: string | undefined;
    after?: string | undefined;
  }): Promise<FollowableProjectPage> {
    this.listed.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    const page = Number(props.after ?? 0);
    return {
      projects: this.pages[page] ?? [],
      nextCursor: page + 1 < this.pages.length ? String(page + 1) : null,
    };
  }
}

/** Remembers the connections whose Project follows changed, and fails when told to. */
export class RecordingGithubProjectFollowListener implements GithubProjectFollowListener {
  readonly changed: string[] = [];
  failing = false;

  async followsChanged(props: { connectionId: string }): Promise<void> {
    this.changed.push(props.connectionId);
    if (this.failing) {
      throw new Error('The read could not start');
    }
  }
}
