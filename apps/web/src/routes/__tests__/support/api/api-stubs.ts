import type { IncomingMessage, ServerResponse } from 'node:http';
import { BenchesStub } from '#routes/__tests__/support/benches/benches-stub.ts';
import { PushStub } from '#routes/__tests__/support/push/push-stub.ts';
import { StubRequest } from '#routes/__tests__/support/stub-request.ts';

const servedPaths = /^\/api\/(push|benches)\//u;

/** The `/api` routes that answer with a status and a JSON body: `/api/push` is `PushStub` and `/api/benches` is `BenchesStub`. */
export class ApiStubs {
  private readonly push = new PushStub();
  private readonly benches = new BenchesStub();

  reset(): void {
    this.push.reset();
    this.benches.reset();
  }

  /** Answers the request and says so, or answers `false` when its path isn't one of these stubs' routes. */
  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<boolean> {
    const { pathname } = props.url;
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
