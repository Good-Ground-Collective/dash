import type { IncomingMessage, ServerResponse } from 'node:http';
import { BenchesStub } from '#support/benches/benches-stub.ts';
import { GithubProjectFollowsStub } from '#support/github-follows/github-project-follows-stub.ts';
import { PushStub } from '#support/push/push-stub.ts';
import { StubRequest } from '#support/stub-request.ts';

const servedPaths = /^\/api\/(push|benches)\//u;

/** The `/api` routes that answer with a status and a JSON body: `/api/push` is `PushStub`, `/api/benches` is `BenchesStub` and a connection's GitHub Projects are `GithubProjectFollowsStub`. */
export class ApiStubs {
  private readonly push = new PushStub();
  private readonly benches = new BenchesStub();
  private readonly githubFollows = new GithubProjectFollowsStub();

  reset(): void {
    this.push.reset();
    this.benches.reset();
    this.githubFollows.reset();
  }

  /** Answers the request and says so, or answers `false` when its path isn't one of these stubs' routes. */
  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<boolean> {
    const { pathname } = props.url;
    if (GithubProjectFollowsStub.handles(pathname)) {
      StubRequest.respond({
        response: props.response,
        answer: this.githubFollows.serve({
          method: props.request.method ?? 'GET',
          pathname,
          query: props.url.searchParams,
          body: await StubRequest.body(props.request),
          signedIn: props.signedIn,
        }),
      });
      return true;
    }
    if (!servedPaths.test(pathname)) {
      return false;
    }

    const stub = pathname.startsWith('/api/push/') ? this.push : this.benches;
    const answer = stub.serve({
      method: props.request.method ?? 'GET',
      pathname,
      body: await StubRequest.body(props.request),
      signedIn: props.signedIn,
    });
    StubRequest.respond({ response: props.response, answer });
    return true;
  }
}
