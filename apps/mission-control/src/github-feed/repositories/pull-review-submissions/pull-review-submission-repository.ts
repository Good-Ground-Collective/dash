import { and, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import {
  beginPullReviewSubmissionPropsSchema,
  finishPullReviewSubmissionPropsSchema,
  findPullReviewSubmissionByKeyPropsSchema,
  findPullReviewSubmissionPropsSchema,
  type BeginPullReviewSubmissionProps,
  type FindPullReviewSubmissionByKeyProps,
  type FindPullReviewSubmissionProps,
  type FinishPullReviewSubmissionProps,
  type PullReviewSubmissionRow,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import { PullReviewSubmissionRaceError } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-errors.ts';
import { githubPullReviewSubmissionTable } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submissions-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The record of every review Dash posts for a person. Every call touches only the rows of the person it names. */
export interface PullReviewSubmissionRepository {
  /** Records a pending review before it is posted. A key the person already used answers its row with `replayed: true` and changes nothing. */
  begin(
    props: BeginPullReviewSubmissionProps,
  ): Promise<{ row: PullReviewSubmissionRow; replayed: boolean }>;
  /** Marks a pending review submitted or failed. Answers false when the person has no such review or it already finished. */
  finish(props: FinishPullReviewSubmissionProps): Promise<boolean>;
  /** The person's review, or null when they have none with that id. An id that is not a uuid names no review, so it answers null. */
  find(
    props: FindPullReviewSubmissionProps,
  ): Promise<PullReviewSubmissionRow | null>;
  /**
   * The person's review made under that key in any workspace, or null when they have none. A key
   * that is not a uuid was never used, so it answers null.
   */
  findByKey(
    props: FindPullReviewSubmissionByKeyProps,
  ): Promise<PullReviewSubmissionRow | null>;
}

type SubmissionRecord = typeof githubPullReviewSubmissionTable.$inferSelect;

export class DrizzlePullReviewSubmissionRepository implements PullReviewSubmissionRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async begin(
    props: BeginPullReviewSubmissionProps,
  ): Promise<{ row: PullReviewSubmissionRow; replayed: boolean }> {
    const begun = beginPullReviewSubmissionPropsSchema.parse(props);

    return this.database.inWorkspace(begun.workspaceId, async (tx) => {
      const [created] = await tx
        .insert(githubPullReviewSubmissionTable)
        .values({
          userId: begun.userId,
          workspaceId: begun.workspaceId,
          idempotencyKey: begun.idempotencyKey,
          pullRequestNodeId: begun.pullRequestId,
          connectionId: begun.connectionId,
          connectionKind: begun.connectionKind,
          repository: begun.repository,
          number: begun.number,
          event: begun.event,
          body: begun.body,
          commitId: begun.commitId,
          postedAs: begun.postedAs,
          requestedAt: begun.requestedAt,
        })
        .onConflictDoNothing({
          target: [
            githubPullReviewSubmissionTable.userId,
            githubPullReviewSubmissionTable.idempotencyKey,
          ],
        })
        .returning();
      if (created !== undefined) {
        return {
          row: DrizzlePullReviewSubmissionRepository.row(created),
          replayed: false,
        };
      }

      const [existing] = await tx
        .select()
        .from(githubPullReviewSubmissionTable)
        .where(
          and(
            eq(githubPullReviewSubmissionTable.userId, begun.userId),
            eq(
              githubPullReviewSubmissionTable.idempotencyKey,
              begun.idempotencyKey,
            ),
          ),
        );
      if (existing === undefined) {
        throw new PullReviewSubmissionRaceError();
      }
      return {
        row: DrizzlePullReviewSubmissionRepository.row(existing),
        replayed: true,
      };
    });
  }

  async finish(props: FinishPullReviewSubmissionProps): Promise<boolean> {
    const finished = finishPullReviewSubmissionPropsSchema.parse(props);
    const outcome = finished.outcome;
    const outcomeColumns =
      outcome.status === 'submitted'
        ? {
            status: outcome.status,
            githubReviewId: outcome.githubReviewId,
            githubReviewUrl: outcome.githubReviewUrl,
          }
        : { status: outcome.status, errorCode: outcome.errorCode };

    const changed = await this.database.inWorkspace(
      finished.workspaceId,
      (tx) =>
        tx
          .update(githubPullReviewSubmissionTable)
          .set({ ...outcomeColumns, finishedAt: finished.finishedAt })
          .where(
            and(
              eq(githubPullReviewSubmissionTable.id, finished.id),
              eq(githubPullReviewSubmissionTable.userId, finished.userId),
              eq(githubPullReviewSubmissionTable.status, 'pending'),
            ),
          )
          .returning({ id: githubPullReviewSubmissionTable.id }),
    );
    return changed.length > 0;
  }

  async find(
    props: FindPullReviewSubmissionProps,
  ): Promise<PullReviewSubmissionRow | null> {
    const parsed = findPullReviewSubmissionPropsSchema.safeParse(props);
    if (!parsed.success) {
      return null;
    }
    return this.database.inWorkspace(parsed.data.workspaceId, (tx) =>
      this.findWhere(
        tx,
        and(
          eq(githubPullReviewSubmissionTable.userId, parsed.data.userId),
          eq(githubPullReviewSubmissionTable.id, parsed.data.id),
        ),
      ),
    );
  }

  async findByKey(
    props: FindPullReviewSubmissionByKeyProps,
  ): Promise<PullReviewSubmissionRow | null> {
    const parsed = findPullReviewSubmissionByKeyPropsSchema.safeParse(props);
    if (!parsed.success) {
      return null;
    }
    return this.findWhere(
      this.database.system,
      and(
        eq(githubPullReviewSubmissionTable.userId, parsed.data.userId),
        eq(
          githubPullReviewSubmissionTable.idempotencyKey,
          parsed.data.idempotencyKey,
        ),
      ),
    );
  }

  private async findWhere(
    executor: DatabaseExecutor,
    condition: SQL | undefined,
  ): Promise<PullReviewSubmissionRow | null> {
    const [found] = await executor
      .select()
      .from(githubPullReviewSubmissionTable)
      .where(condition);
    return found === undefined
      ? null
      : DrizzlePullReviewSubmissionRepository.row(found);
  }

  private static row(record: SubmissionRecord): PullReviewSubmissionRow {
    return {
      id: record.id,
      userId: record.userId,
      idempotencyKey: record.idempotencyKey,
      pullRequestId: record.pullRequestNodeId,
      connectionId: record.connectionId,
      connectionKind: record.connectionKind,
      repository: record.repository,
      number: record.number,
      event: record.event,
      body: record.body,
      commitId: record.commitId,
      postedAs: record.postedAs,
      status: record.status,
      githubReviewId: record.githubReviewId,
      githubReviewUrl: record.githubReviewUrl,
      errorCode: record.errorCode,
      requestedAt: record.requestedAt,
      finishedAt: record.finishedAt,
    };
  }
}
