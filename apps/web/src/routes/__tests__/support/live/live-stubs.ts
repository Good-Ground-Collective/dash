import type { IncomingMessage, ServerResponse } from 'node:http';
import { ArtifactCommentsStub } from '#support/artifacts/artifact-comments-stub.ts';
import { ArtifactLibraryStub } from '#support/artifacts/artifact-library-stub.ts';
import { AgentSessionRows } from './agents/agent-session-rows.ts';
import { AgentsStub } from './agents/agents-stub.ts';
import { BriefingsStub } from './briefings/briefings-stub.ts';
import { EventStreamStub } from './event-stream-stub.ts';
import { MentionsStub } from './mentions/mentions-stub.ts';
import { NeedsYouDiagnosticsStub } from './needs-you-diagnostics/needs-you-diagnostics-stub.ts';
import { NeedsYouStub } from './needs-you/needs-you-stub.ts';
import { PresenceStub } from './presence/presence-stub.ts';
import { ReviewPicksStub } from './review-picks/review-picks-stub.ts';
import { SummariesStub } from './summaries/summaries-stub.ts';

/** Mission Control's live pieces for `MissionControlStub`: `/events`, which `BriefingsStub`, `NeedsYouStub` and `AgentsStub` all publish on, and those three stubs themselves, with `ArtifactCommentsStub` (the comments on an artifact, also publishing on `/events`), `ArtifactLibraryStub` (the artifacts to list and open), `SummariesStub`, `PresenceStub` (also publishing on `/events`), `MentionsStub`, `NeedsYouDiagnosticsStub` and `ReviewPicksStub` beside them, the last also publishing on `/events`. */
export class LiveStubs {
  private readonly events = new EventStreamStub();
  private readonly briefings = new BriefingsStub({ events: this.events });
  private readonly needsYou = new NeedsYouStub({ events: this.events });
  private readonly artifactComments = new ArtifactCommentsStub({
    events: this.events,
  });
  private readonly artifactLibrary = new ArtifactLibraryStub({
    events: this.events,
  });
  private readonly reviewPicks = new ReviewPicksStub({ events: this.events });
  private readonly summaries = new SummariesStub();
  private readonly presence = new PresenceStub({ events: this.events });
  private readonly diagnostics = new NeedsYouDiagnosticsStub();
  private readonly mentions = new MentionsStub({
    dismissed: (mention) => {
      this.needsYou.dismissMention(mention);
    },
  });
  private readonly agents = new AgentsStub({
    events: this.events,
    alsoReported: () =>
      this.needsYou.reportedSessions().map((session) =>
        AgentSessionRows.row({
          ...session,
          agentId: null,
          status: 'working',
          minutesAgo: session.lost === true ? 31 : 1,
          liveness: session.lost === true ? 'lost' : 'live',
        }),
      ),
  });

  /** Sends a frame to every open `/events` stream. */
  publish(frame: { type: string; data: object }): void {
    this.events.publish(frame);
  }

  /** False when the request is none of theirs. */
  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): boolean {
    const { pathname } = props.url;
    if (pathname === '/events') {
      this.events.open(props);
    } else if (pathname.startsWith('/briefing')) {
      this.briefings.serve(props);
    } else if (pathname.startsWith('/review-picks/')) {
      this.reviewPicks.serve(props);
    } else if (pathname.startsWith('/api/needs-you')) {
      this.needsYou.serve(props);
    } else if (ArtifactLibraryStub.serves(pathname)) {
      this.artifactLibrary.serve(props);
    } else if (ArtifactCommentsStub.serves(pathname)) {
      void this.artifactComments.serve(props);
    } else if (
      pathname === '/api/agents/sessions' ||
      pathname.startsWith('/api/agents/__stub')
    ) {
      this.agents.serve(props);
    } else if (NeedsYouDiagnosticsStub.serves(pathname)) {
      this.diagnostics.serve(props);
    } else if (PresenceStub.serves(pathname)) {
      void this.presence.serve(props);
    } else if (SummariesStub.serves(pathname)) {
      void this.summaries.serve(props);
    } else if (MentionsStub.serves(pathname)) {
      void this.mentions.serve(props);
    } else {
      return false;
    }
    return true;
  }

  reset(): void {
    this.briefings.reset();
    this.needsYou.reset();
    this.artifactComments.reset();
    this.artifactLibrary.reset();
    this.reviewPicks.reset();
    this.agents.reset();
    this.summaries.reset();
    this.presence.reset();
    this.mentions.reset();
    this.diagnostics.reset();
    this.events.drop();
  }
}
