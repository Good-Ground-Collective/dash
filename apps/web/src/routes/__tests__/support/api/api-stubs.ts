import type { IncomingMessage, ServerResponse } from 'node:http';
import { AgentProfilesStub } from '#support/agent-profiles/agent-profiles-stub.ts';
import { ArtifactFrameStub } from '#support/artifacts/artifact-frame-stub.ts';
import { BenchReportsStub } from '#support/benches/bench-reports-stub.ts';
import { BenchesStub } from '#support/benches/benches-stub.ts';
import { GithubProjectFollowsStub } from '#support/github-follows/github-project-follows-stub.ts';
import { PushStub } from '#support/push/push-stub.ts';
import { ServiceAccountsStub } from '#support/service-accounts-stub.ts';
import { StubRequest } from '#support/stub-request.ts';
import { chatTaskId, StubTaskChat } from '#support/tasks/stub-task-chat.ts';
import { TasksStub } from '#support/tasks/tasks-stub.ts';

const completeUpdatePath = '/api/benches/__stub/complete-update';
const failUpdatePath = '/api/benches/__stub/fail-update';
const servedPaths = /^\/api\/(push\/|benches(\/|$))/u;

/** The artifact origin's frame pages at `/v/...`, which `ArtifactFrameStub` answers, and the `/api` routes that answer with a status and a JSON body: `/api/push` is `PushStub`, `/api/benches` is `BenchReportsStub` for what benches report and `BenchesStub` for what they watch and update (its `__stub/complete-update` finishes pending updates and has `BenchReportsStub` report the new versions, and its `__stub/fail-update` fails them) and a connection's GitHub Projects are `GithubProjectFollowsStub`, and `/api/tasks` is `StubTaskChat` for its one chat and `TasksStub` for the rest, and `/api/agent-profiles` is `AgentProfilesStub`. */
export class ApiStubs {
  /** The person's service accounts, which `/api/auth` lists and agent profiles take their benches from. */
  readonly serviceAccounts = new ServiceAccountsStub();
  private readonly push = new PushStub();
  private readonly benches = new BenchesStub();
  private readonly benchReports: BenchReportsStub;
  private readonly githubFollows = new GithubProjectFollowsStub();
  private readonly artifactFrames = new ArtifactFrameStub();
  private readonly tasks: TasksStub;
  private readonly taskChat: StubTaskChat;
  private readonly agentProfiles = new AgentProfilesStub({
    benchName: (benchId) => this.serviceAccounts.benchName(benchId),
  });

  constructor(props: {
    live: () => { publish: (frame: { type: string; data: object }) => void };
  }) {
    this.benchReports = new BenchReportsStub({
      publish: (frame) => props.live().publish(frame),
    });
    this.tasks = new TasksStub({
      publish: (frame) => props.live().publish(frame),
    });
    this.taskChat = new StubTaskChat({
      publish: (frame) => props.live().publish(frame),
    });
  }

  reset(): void {
    this.push.reset();
    this.benches.reset();
    this.benchReports.reset();
    this.githubFollows.reset();
    this.tasks.reset();
    this.taskChat.reset();
    this.agentProfiles.reset();
  }

  /** Answers the request and says so, or answers `false` when its path isn't one of these stubs' routes. */
  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<boolean> {
    const { pathname } = props.url;
    if (ArtifactFrameStub.handles(pathname)) {
      this.artifactFrames.serve({
        response: props.response,
        url: props.url,
      });
      return true;
    }
    if (GithubProjectFollowsStub.handles(pathname)) {
      return this.serveGithubFollows(props);
    }
    if (AgentProfilesStub.handles(pathname)) {
      return this.serveAgentProfiles(props);
    }
    if (TasksStub.handles(pathname)) {
      return this.serveTasks(props);
    }
    if (!servedPaths.test(pathname)) {
      return false;
    }

    const method = props.request.method ?? 'GET';
    if (method === 'POST' && this.finishUpdates(pathname)) {
      StubRequest.respond({
        response: props.response,
        answer: { status: 204, body: null },
      });
      return true;
    }
    const reported = this.benchReports.serve({
      method,
      pathname,
      query: props.url.searchParams,
      signedIn: props.signedIn,
    });
    const stub = pathname.startsWith('/api/push/') ? this.push : this.benches;
    const answer =
      reported ??
      stub.serve({
        method,
        pathname,
        body: await StubRequest.body(props.request),
        signedIn: props.signedIn,
      });
    StubRequest.respond({ response: props.response, answer });
    return true;
  }

  private async serveGithubFollows(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<true> {
    StubRequest.respond({
      response: props.response,
      answer: this.githubFollows.serve({
        method: props.request.method ?? 'GET',
        pathname: props.url.pathname,
        query: props.url.searchParams,
        body: await StubRequest.body(props.request),
        signedIn: props.signedIn,
      }),
    });
    return true;
  }

  private async serveAgentProfiles(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<true> {
    StubRequest.respond({
      response: props.response,
      answer: this.agentProfiles.serve({
        method: props.request.method ?? 'GET',
        pathname: props.url.pathname,
        query: props.url.searchParams,
        body: await StubRequest.body(props.request),
        signedIn: props.signedIn,
      }),
    });
    return true;
  }

  private async serveTasks(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<true> {
    const asked = {
      method: props.request.method ?? 'GET',
      pathname: props.url.pathname,
      query: props.url.searchParams,
      body: await StubRequest.body(props.request),
      signedIn: props.signedIn,
    };
    const picture = props.signedIn
      ? this.taskChat.images.picture({ ...asked, taskId: chatTaskId })
      : null;
    if (picture !== null) {
      props.response
        .writeHead(200, { 'content-type': 'image/png' })
        .end(picture);
      return true;
    }
    StubRequest.respond({
      response: props.response,
      answer: this.taskChat.serve(asked) ?? this.tasks.serve(asked),
    });
    return true;
  }

  private finishUpdates(pathname: string): boolean {
    if (pathname === completeUpdatePath) {
      this.benchReports.applyHarnessVersions(this.benches.completeUpdates());
      return true;
    }
    if (pathname === failUpdatePath) {
      this.benches.failUpdates();
      return true;
    }
    return false;
  }
}
