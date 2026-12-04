import type {
  ActivityCheck,
  ActivityDefaultBranch,
  ActivityRepository,
  ActivityRun,
  GuestActivityQuery,
  GuestDefaultBranchWatch,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  githubGuestBranchSchema,
  githubGuestRepositorySchema,
  githubGuestWorkflowRunsSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestCheckRecords } from '#src/services/github-guest/github-guest-check-records.ts';
import { DefaultBranchNotice } from '#src/services/github-guest/default-branches/default-branch-notice.ts';
import { UnreadableDefaultBranch } from '#src/services/github-guest/default-branches/unreadable-default-branch.ts';
import type { GuestOrganizationRepositories } from '#src/services/github-guest/default-branches/github-guest-organization-repositories.ts';
import type { GuestHeadChecks } from '#src/services/github-guest/head-checks/github-guest-head-checks.ts';

/** The most repositories whose default branch one read looks at, so a rule such as `*` cannot spend the token's rate limit on a whole organization. */
export const defaultBranchRepositoryCap = 30;

const workflowRunsPageSize = 50;

const githubGuestDefaultBranchesPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
  headChecks: z.custom<GuestHeadChecks>(),
  organizationRepositories: z.custom<GuestOrganizationRepositories>(),
});

/** What a person's watched default branches show: the same records an installation's read of them gives. `truncated` is true when more repositories were watched than were read, or the organization's repository list was cut short. */
export interface DefaultBranchesRead {
  repositories: ActivityRepository[];
  branches: ActivityDefaultBranch[];
  checks: ActivityCheck[];
  runs: ActivityRun[];
  truncated: boolean;
  notice: string | null;
}

/** Reads the default branches of the repositories a person watches, with their own token. */
export interface GuestDefaultBranches {
  /** Reads what `query.defaultBranches` asks for, and nothing when the query leaves it out. */
  read(props: { query: GuestActivityQuery }): Promise<DefaultBranchesRead>;
}

/**
 * Reads each watched repository's default branch head, its check runs and statuses, and
 * the workflow runs on it, every one conditionally. The repositories are the ones the person
 * watches by name and the ones a watch rule covers, those that were failing ahead of the
 * rest, up to {@link defaultBranchRepositoryCap}. A failing repository is read by name, so a
 * refused or cut short organization list never hides it. A repository no watch covers is never
 * read, nor is one that answers under another organization or a name no watch covers, as after
 * a transfer. The organization's repositories are listed only when a rule could cover one.
 *
 * A head whose checks the token cannot read is recorded with no state, never a passing one,
 * and a head the token cannot read at all is left out. No check names a job, which needs the
 * App.
 */
export class GithubGuestDefaultBranches implements GuestDefaultBranches {
  private readonly reads: GithubConditionalReads;
  private readonly headChecks: GuestHeadChecks;
  private readonly organizationRepositories: GuestOrganizationRepositories;

  constructor(props: z.input<typeof githubGuestDefaultBranchesPropsSchema>) {
    const parsed = githubGuestDefaultBranchesPropsSchema.parse(props);
    this.reads = parsed.reads;
    this.headChecks = parsed.headChecks;
    this.organizationRepositories = parsed.organizationRepositories;
  }

  async read(props: {
    query: GuestActivityQuery;
  }): Promise<DefaultBranchesRead> {
    const { query } = props;
    const read: DefaultBranchesRead = {
      repositories: [],
      branches: [],
      checks: [],
      runs: [],
      truncated: false,
      notice: null,
    };
    const watch = query.defaultBranches;
    if (watch === undefined) {
      return read;
    }

    const listed =
      watch.covers === null
        ? null
        : await this.organizationRepositories.list({ query });
    const known = new Map(
      (listed?.repositories ?? []).map((repository) => [
        repository.fullName.toLowerCase(),
        repository,
      ]),
    );
    const names = GithubGuestDefaultBranches.inReadingOrder({
      watch,
      listed: listed?.repositories ?? [],
    });
    read.truncated =
      names.length > defaultBranchRepositoryCap ||
      (listed !== null && !listed.complete);
    read.notice = DefaultBranchNotice.of({
      organization: query.organization,
      cap: defaultBranchRepositoryCap,
      matched: names.length,
      listed,
    });

    const covered = GithubGuestDefaultBranches.coveredBy(watch);
    for (const fullName of names.slice(0, defaultBranchRepositoryCap)) {
      await this.readWatched({
        query,
        fullName,
        listed: known.get(fullName.toLowerCase()),
        covered,
        read,
      });
    }
    return read;
  }

  private async readWatched(props: {
    query: GuestActivityQuery;
    fullName: string;
    listed: ActivityRepository | undefined;
    covered: (name: string) => boolean;
    read: DefaultBranchesRead;
  }): Promise<void> {
    const { query, fullName, read } = props;
    const lookup =
      props.listed === undefined
        ? await this.repository({ query, fullName })
        : { repository: props.listed };
    if ('refusal' in lookup) {
      read.repositories.push(
        UnreadableDefaultBranch.repository({
          fullName,
          refusal: lookup.refusal,
        }),
      );
      return;
    }

    const { repository } = lookup;
    if (
      !repository.archived &&
      GithubGuestDefaultBranches.stillInScope({
        repository,
        organization: query.organization,
        covered: props.covered,
      })
    ) {
      const unreadableReason = await this.readBranch({
        query,
        repository,
        read,
      });
      read.repositories.push({ ...repository, unreadableReason });
    }
  }

  private async readBranch(props: {
    query: GuestActivityQuery;
    repository: ActivityRepository;
    read: DefaultBranchesRead;
  }): Promise<string | null> {
    const { query, repository, read } = props;
    if (repository.defaultBranch === null) {
      return null;
    }
    const [owner = '', repo = ''] = repository.fullName.split('/');
    const head = await this.reads.getOrNothing({
      scope: query.connectionId,
      route: 'GET /repos/{owner}/{repo}/branches/{branch}',
      parameters: { owner, repo, branch: repository.defaultBranch },
      token: query.token,
      schema: githubGuestBranchSchema,
    });
    if (head === null) {
      return UnreadableDefaultBranch.branchHidden();
    }

    const headSha = head.data;
    const { checks, readable, truncated, failing } = await this.headChecks.read(
      {
        query,
        fullName: repository.fullName,
        sha: headSha,
      },
    );
    const runs = await this.workflowRuns({
      query,
      repository,
      branch: repository.defaultBranch,
      headSha,
    });
    read.branches.push(
      GithubGuestCheckRecords.defaultBranch({
        repository,
        branch: repository.defaultBranch,
        headSha,
        checks,
        readable,
        checksTruncated: truncated,
        combinedStatusFailing: failing,
        runs,
      }),
    );
    read.checks.push(
      ...GithubGuestCheckRecords.defaultBranchChecks({
        repository,
        headSha,
        checks,
      }),
    );
    read.runs.push(
      ...GithubGuestCheckRecords.defaultBranchRuns({ repository, runs }),
    );
    return UnreadableDefaultBranch.checksReason({ readable, failing, checks });
  }

  private async workflowRuns(props: {
    query: GuestActivityQuery;
    repository: ActivityRepository;
    branch: string;
    headSha: string;
  }) {
    const [owner = '', repo = ''] = props.repository.fullName.split('/');
    const read = await this.reads.getOrNothing({
      scope: props.query.connectionId,
      route: 'GET /repos/{owner}/{repo}/actions/runs',
      parameters: {
        owner,
        repo,
        branch: props.branch,
        head_sha: props.headSha,
        per_page: workflowRunsPageSize,
      },
      token: props.query.token,
      schema: githubGuestWorkflowRunsSchema,
    });
    return read?.data ?? [];
  }

  private async repository(props: {
    query: GuestActivityQuery;
    fullName: string;
  }): Promise<
    { repository: ActivityRepository } | { refusal: 'refused' | 'absent' }
  > {
    const [owner = '', repo = ''] = props.fullName.split('/');
    const read = await this.reads.getOrRefusal({
      scope: props.query.connectionId,
      route: 'GET /repos/{owner}/{repo}',
      parameters: { owner, repo },
      token: props.query.token,
      schema: githubGuestRepositorySchema,
    });
    return read.outcome === 'read'
      ? { repository: read.data }
      : { refusal: read.outcome };
  }

  private static coveredBy(
    watch: GuestDefaultBranchWatch,
  ): (name: string) => boolean {
    const watched = new Set(watch.watched.map((name) => name.toLowerCase()));
    return (name) =>
      watched.has(name.toLowerCase()) || watch.covers?.(name) === true;
  }

  /** Whether a repository GitHub answered for by name is still one the person watches, in the organization the token was given for. A repository transferred or renamed since the watch was set answers under its new name, which no watch covers. */
  private static stillInScope(props: {
    repository: ActivityRepository;
    organization: string;
    covered: (name: string) => boolean;
  }): boolean {
    const owner = props.repository.fullName.split('/')[0] ?? '';
    return (
      owner.toLowerCase() === props.organization.toLowerCase() &&
      props.covered(props.repository.fullName)
    );
  }

  /** Covered repositories that were failing first, so the cap never hides a failure the person is already told of, then the rest of the watched ones, then the rest of the covered ones in the order GitHub listed them. A failing repository no watch covers is left out. */
  private static inReadingOrder(props: {
    watch: GuestDefaultBranchWatch;
    listed: readonly ActivityRepository[];
  }): string[] {
    const { watch } = props;
    const covered = GithubGuestDefaultBranches.coveredBy(watch);
    const matched = props.listed
      .filter(({ fullName, archived }) => !archived && covered(fullName))
      .map(({ fullName }) => fullName);

    const names = new Map<string, string>();
    for (const name of [
      ...watch.failing.filter(covered),
      ...watch.watched,
      ...matched,
    ]) {
      names.set(name.toLowerCase(), names.get(name.toLowerCase()) ?? name);
    }
    return [...names.values()];
  }
}
