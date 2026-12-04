import {
  type ActivityCheck,
  type ActivityCheckState,
  webUrlSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

const settledCheckStates = new Map<string, ActivityCheckState>([
  ['success', 'success'],
  ['skipped', 'skipped'],
  ['failure', 'failure'],
  ['timed_out', 'failure'],
  ['cancelled', 'failure'],
  ['action_required', 'failure'],
  ['startup_failure', 'failure'],
]);

/** A check run's conclusion as a state, failing on the conclusions an installation's read counts as failures. Any other conclusion of a completed run, `neutral` and `stale` among them, is neutral, and a run with no conclusion yet is pending. */
const checkRunStateSchema = z
  .object({
    status: z.string(),
    conclusion: z.string().nullable(),
  })
  .transform(({ status, conclusion }): ActivityCheckState =>
    status !== 'completed' || conclusion === null
      ? 'pending'
      : (settledCheckStates.get(conclusion) ?? 'neutral'),
  );

export type GithubGuestCheck = Pick<
  ActivityCheck,
  'name' | 'kind' | 'app' | 'state' | 'url' | 'description'
>;

/** One page of a head commit's checks, with how many GitHub says the commit has in all. */
export interface GithubGuestCheckPage {
  checks: GithubGuestCheck[];
  totalCount: number;
}

/** `GET /repos/{owner}/{repo}/commits/{sha}/check-runs`. */
export const githubGuestCheckRunsSchema = z
  .object({
    total_count: z.int().nonnegative().optional(),
    check_runs: z.array(
      z
        .object({
          name: z.string().min(1),
          status: z.string(),
          conclusion: z.string().nullable(),
          html_url: webUrlSchema.nullable().catch(null),
          app: z.object({ slug: z.string().min(1) }).nullable(),
          output: z
            .object({ summary: z.string().nullable() })
            .nullable()
            .default(null),
        })
        .transform((run) => ({
          name: run.name,
          kind: 'check_run' as const,
          app: run.app?.slug ?? null,
          state: checkRunStateSchema.parse(run),
          url: run.html_url,
          description: run.output?.summary ?? null,
        })),
    ),
  })
  .transform((runs): GithubGuestCheckPage => ({
    checks: runs.check_runs,
    totalCount: runs.total_count ?? runs.check_runs.length,
  }));

const commitStatusStates = new Map<string, ActivityCheckState>([
  ['success', 'success'],
  ['pending', 'pending'],
]);

/** `GET /repos/{owner}/{repo}/commits/{sha}/status`: the commit statuses beside the check runs. `failing` is true when GitHub's combined state is failure or error, which counts the statuses a page does not show. */
export const githubGuestCommitStatusSchema = z
  .object({
    state: z.string().optional(),
    total_count: z.int().nonnegative().optional(),
    statuses: z.array(
      z
        .object({
          context: z.string().min(1),
          state: z.string(),
          target_url: webUrlSchema.nullable().catch(null),
          description: z.string().nullable(),
        })
        .transform((status) => ({
          name: status.context,
          kind: 'status' as const,
          app: null,
          state: commitStatusStates.get(status.state) ?? 'failure',
          url: status.target_url,
          description: status.description,
        })),
    ),
  })
  .transform((combined): GithubGuestCheckPage & { failing: boolean } => ({
    checks: combined.statuses,
    totalCount: combined.total_count ?? combined.statuses.length,
    failing: combined.state === 'failure' || combined.state === 'error',
  }));
