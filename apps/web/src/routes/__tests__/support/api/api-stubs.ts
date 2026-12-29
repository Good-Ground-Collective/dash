import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { AgentProfilesStub } from '#support/agent-profiles/agent-profiles-stub.ts';
import { ClaudeTokensStub } from '#support/agent-profiles/claude-tokens-stub.ts';
import { ArtifactFrameStub } from '#support/artifacts/artifact-frame-stub.ts';
import { BenchReportsStub } from '#support/benches/bench-reports-stub.ts';
import { BenchesStub } from '#support/benches/benches-stub.ts';
import { GithubProjectFollowsStub } from '#support/github-follows/github-project-follows-stub.ts';
import { GithubWebhookStub } from '#support/github/webhooks/github-webhook-stub.ts';
import { PushStub } from '#support/push/push-stub.ts';
import { ServiceAccountsStub } from '#support/service-accounts-stub.ts';
import { type StubPerson, StubRequest } from '#support/stub-request.ts';
import { chatTaskId, StubTaskChat } from '#support/tasks/stub-task-chat.ts';
import { TasksStub } from '#support/tasks/tasks-stub.ts';
import { WorkspacesStub } from '#support/workspaces/workspaces-stub.ts';

const completeUpdatePath = '/api/benches/__stub/complete-update';
const failUpdatePath = '/api/benches/__stub/fail-update';
const servedPaths = /^\/api\/(push\/|benches(\/|$))/u;

/** A stub whose routes each answer with a status and a JSON body, or none. */
interface JsonStub {
  serve(asked: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): { status: number; body: object | null };
}

export const apiStubsPropsSchema = z.object({
  live: z.custom<
    () => { publish: (frame: { type: string; data: object }) => void }
  >((value) => value instanceof Function),
  account: z.custom<() => StubPerson | null>(
    (value) => value instanceof Function,
  ),
  stale: z.custom<() => boolean>((value) => value instanceof Function),
});

/**
 * The Mission Control `/api` routes and artifact frame pages the e2e server fakes; each `*Stub`
 * documents its own.
 */
export class ApiStubs {
  /** The person's service accounts, which `/api/auth` lists and agent profiles take their benches from. */
  readonly serviceAccounts = new ServiceAccountsStub();
  /** The person's workspaces and their invites, which `/api/auth` sign-ups join. */
  readonly workspaces: WorkspacesStub;
  private readonly push = new PushStub();
  private readonly claudeTokens: ClaudeTokensStub;
  private readonly benches = new BenchesStub();
  private readonly benchReports: BenchReportsStub;
  private readonly githubFollows = new GithubProjectFollowsStub();
  private readonly githubWebhook = new GithubWebhookStub();
  private readonly artifactFrames = new ArtifactFrameStub();
  private readonly tasks: TasksStub;
  private readonly taskChat: StubTaskChat;
  private readonly agentProfiles = new AgentProfilesStub({
    benchName: (benchId) => this.serviceAccounts.benchName(benchId),
  });

  constructor(props: z.input<typeof apiStubsPropsSchema>) {
    const { live, account, stale } = apiStubsPropsSchema.parse(props);
    this.workspaces = new WorkspacesStub({
      account,
      stale,
      publish: (frame) => live().publish(frame),
    });
    this.claudeTokens = new ClaudeTokensStub({
      addAgents: (agents) => this.agentProfiles.add(agents),
      publish: (frame) => live().publish(frame),
    });
    this.benchReports = new BenchReportsStub({
      publish: (frame) => live().publish(frame),
    });
    this.tasks = new TasksStub({
      publish: (frame) => live().publish(frame),
    });
    this.taskChat = new StubTaskChat({
      publish: (frame) => live().publish(frame),
    });
  }

  reset(): void {
    this.serviceAccounts.reset();
    this.push.reset();
    this.workspaces.reset();
    this.claudeTokens.reset();
    this.benches.reset();
    this.benchReports.reset();
    this.githubFollows.reset();
    this.githubWebhook.reset();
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
    const json = this.jsonStub(pathname);
    if (json !== null) {
      return this.serveJson({ ...props, stub: json });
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

  /** The stub that answers `pathname` with a status and a JSON body alone, or `null`. */
  private jsonStub(pathname: string): JsonStub | null {
    if (WorkspacesStub.handles(pathname)) return this.workspaces;
    if (GithubProjectFollowsStub.handles(pathname)) return this.githubFollows;
    if (GithubWebhookStub.handles(pathname)) return this.githubWebhook;
    if (ClaudeTokensStub.handles(pathname)) return this.claudeTokens;
    if (AgentProfilesStub.handles(pathname)) return this.agentProfiles;
    return null;
  }

  private async serveJson(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
    stub: JsonStub;
  }): Promise<true> {
    StubRequest.respond({
      response: props.response,
      answer: props.stub.serve({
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
