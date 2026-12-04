import type { IncomingMessage } from 'node:http';
import { PullReviewsStub } from '#support/github/reviews/pull-reviews-stub.ts';
import { GithubPullDetailsStub } from './github-pull-details-stub.ts';

interface StubJson {
  status: number;
  body: object;
}

/** What a pull request's page reads and writes in the e2e tests: its live details, and whether and how the person may review it. */
export class GithubPullStubs {
  readonly details = new GithubPullDetailsStub();
  private readonly reviews = new PullReviewsStub();

  reset(): void {
    this.details.reset();
    this.reviews.reset();
  }

  /** The answer to a `/pulls/…` page of Mission Control's GitHub routes. */
  reply(props: {
    request: IncomingMessage;
    page: string;
    body: string;
    signedIn: boolean;
    origin: string;
  }): StubJson {
    return (
      this.reviews.reply({ ...props, method: props.request.method ?? 'GET' }) ??
      this.details.details({
        id: decodeURIComponent(props.page.slice('/pulls/'.length)),
        signedIn: props.signedIn,
        origin: props.origin,
      })
    );
  }
}
