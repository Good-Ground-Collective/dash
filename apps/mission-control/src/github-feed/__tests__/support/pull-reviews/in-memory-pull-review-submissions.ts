import type {
  BeginPullReviewSubmissionProps,
  FindPullReviewSubmissionByKeyProps,
  FindPullReviewSubmissionProps,
  FinishPullReviewSubmissionProps,
  PullReviewSubmissionRow,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import type { PullReviewSubmissionRepository } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';

/** Review submission records held in memory, in the order they began. */
export class InMemoryPullReviewSubmissions implements PullReviewSubmissionRepository {
  readonly rows: PullReviewSubmissionRow[] = [];
  /** The workspace each row was begun from, in the same order. */
  readonly workspaces: string[] = [];
  finishFailure: Error | null = null;

  async begin(
    props: BeginPullReviewSubmissionProps,
  ): Promise<{ row: PullReviewSubmissionRow; replayed: boolean }> {
    await Promise.resolve();
    const existing = this.rows.find(
      (row) =>
        row.userId === props.userId &&
        row.idempotencyKey === props.idempotencyKey,
    );
    if (existing !== undefined) {
      return { row: existing, replayed: true };
    }

    const { workspaceId, ...recorded } = props;
    this.workspaces.push(workspaceId);
    const row: PullReviewSubmissionRow = {
      ...recorded,
      id: crypto.randomUUID(),
      status: 'pending',
      githubReviewId: null,
      githubReviewUrl: null,
      errorCode: null,
      finishedAt: null,
    };
    this.rows.push(row);
    return { row, replayed: false };
  }

  async finish(props: FinishPullReviewSubmissionProps): Promise<boolean> {
    await Promise.resolve();
    if (this.finishFailure !== null) {
      throw this.finishFailure;
    }
    const row = this.rows.find(
      (candidate) =>
        candidate.id === props.id && candidate.userId === props.userId,
    );
    if (row === undefined || row.status !== 'pending') {
      return false;
    }

    row.finishedAt = props.finishedAt;
    if (props.outcome.status === 'submitted') {
      row.status = 'submitted';
      row.githubReviewId = props.outcome.githubReviewId;
      row.githubReviewUrl = props.outcome.githubReviewUrl;
    } else {
      row.status = 'failed';
      row.errorCode = props.outcome.errorCode;
    }
    return true;
  }

  async find(
    props: FindPullReviewSubmissionProps,
  ): Promise<PullReviewSubmissionRow | null> {
    await Promise.resolve();
    return (
      this.rows.find(
        (row) => row.id === props.id && row.userId === props.userId,
      ) ?? null
    );
  }

  async findByKey(
    props: FindPullReviewSubmissionByKeyProps,
  ): Promise<PullReviewSubmissionRow | null> {
    await Promise.resolve();
    return (
      this.rows.find(
        (row) =>
          row.userId === props.userId &&
          row.idempotencyKey === props.idempotencyKey,
      ) ?? null
    );
  }
}
