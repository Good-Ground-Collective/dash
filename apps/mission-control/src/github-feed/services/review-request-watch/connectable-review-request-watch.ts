import {
  IgnoringReviewRequestWatch,
  type ReviewRequestWatch,
} from '#src/github-feed/services/review-request-watch/review-request-watch.ts';

/** Passes what it hears to the watch it was last connected to, and to none before that. It lets a module that is built after the feed listen to it. */
export class ConnectableReviewRequestWatch implements ReviewRequestWatch {
  private target: ReviewRequestWatch = new IgnoringReviewRequestWatch();

  get listening(): boolean {
    return this.target.listening !== false;
  }

  connect(watch: ReviewRequestWatch): void {
    this.target = watch;
  }

  async seen(props: {
    userId: string;
    connectionId: string;
    workspaceId: string;
    pullRequestNodeIds: readonly string[];
  }): Promise<void> {
    await this.target.seen(props);
  }
}
