import type { GuestActivityQuery } from '@dash/integrations-core';
import { z } from 'zod';

import {
  type GithubGuestCheck,
  githubGuestCheckRunsSchema,
  githubGuestCommitStatusSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestCheckRecords } from '#src/services/github-guest/github-guest-check-records.ts';

const checksPageSize = 100;

const githubGuestHeadChecksPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

/** The checks found on a head commit. `readable` is false when either read is refused, or when the check runs read is absent (404) but the statuses read is not. `truncated` is true when the commit has more check runs than one page shows. */
export interface HeadChecks {
  checks: GithubGuestCheck[];
  readable: boolean;
  truncated: boolean;
}

/** Reads the checks of a head commit with a person's own token. */
export interface GuestHeadChecks {
  read(props: {
    query: GuestActivityQuery;
    fullName: string;
    sha: string;
  }): Promise<HeadChecks>;
}

/** Check runs and commit statuses of a head commit. Check runs, which is where GitHub Actions reports, can be read only when GitHub lets the token. `GithubGuestCheckRecords.readable` decides whether the two reads leave the checks known; a refusal is never taken for none. Neither fails the poll. */
export class GithubGuestHeadChecks implements GuestHeadChecks {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestHeadChecksPropsSchema>) {
    this.reads = githubGuestHeadChecksPropsSchema.parse(props).reads;
  }

  async read(props: {
    query: GuestActivityQuery;
    fullName: string;
    sha: string;
  }): Promise<HeadChecks> {
    const [owner = '', repo = ''] = props.fullName.split('/');
    const parameters = {
      owner,
      repo,
      ref: props.sha,
      per_page: checksPageSize,
    };
    const [runs, statuses] = await Promise.all([
      this.reads.getOrRefusal({
        scope: props.query.connectionId,
        route: 'GET /repos/{owner}/{repo}/commits/{ref}/check-runs',
        parameters,
        token: props.query.token,
        schema: githubGuestCheckRunsSchema,
      }),
      this.reads.getOrRefusal({
        scope: props.query.connectionId,
        route: 'GET /repos/{owner}/{repo}/commits/{ref}/status',
        parameters,
        token: props.query.token,
        schema: githubGuestCommitStatusSchema,
      }),
    ]);
    const runChecks = runs.outcome === 'read' ? runs.data : [];
    return {
      checks: [
        ...runChecks,
        ...(statuses.outcome === 'read' ? statuses.data : []),
      ],
      readable: GithubGuestCheckRecords.readable({
        runs: runs.outcome,
        statuses: statuses.outcome,
      }),
      truncated: runChecks.length >= checksPageSize,
    };
  }
}
