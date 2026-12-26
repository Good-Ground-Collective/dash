import { z } from 'zod';

import {
  AgentHeartbeatFixtures,
  everyFoundingSessionFilter,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const heardAt = new Date('2026-11-27T10:00:00Z');
export const reportedBy = '00000000-0000-4000-8000-0000000000b1';

const watchdogScenarioPropsSchema = z.object({
  principals:
    z.custom<
      ConstructorParameters<typeof RulesNeedsYouTriage>[0]['principals']
    >(),
  needsYouItems: z.custom<InMemoryNeedsYouItems>().optional(),
});

/** A watchdog over in-memory records on a fixed clock that starts at `heardAt`. */
export class WatchdogScenario {
  readonly records = new InMemoryAgentRecords();
  readonly needsYouItems: InMemoryNeedsYouItems;
  readonly published: LiveEvent[] = [];
  readonly watchdog: PublishingAgentSessionWatchdog;
  readonly sessionQuestions = new RecordedSessionQuestions();

  constructor(props: z.input<typeof watchdogScenarioPropsSchema>) {
    const { principals, needsYouItems } =
      watchdogScenarioPropsSchema.parse(props);
    this.needsYouItems = needsYouItems ?? new InMemoryNeedsYouItems();
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => this.published.push(event));
    this.watchdog = new PublishingAgentSessionWatchdog({
      repository: this.records,
      liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: this.needsYouItems,
        liveEvents,
        principals,
        questions: this.sessionQuestions,
      }),
    });
  }

  /** The `agent.session.updated` events published so far. */
  sessionEvents(): LiveEvent[] {
    return this.published.filter(
      (event) => event.type === 'agent.session.updated',
    );
  }

  /** The audience's workspace of each `agent.session.updated` event published so far, by session id. */
  sessionWorkspaces(): Record<string, string | null> {
    return Object.fromEntries(
      this.sessionEvents().map(({ audience, data }) => [
        z.object({ sessionId: z.string() }).parse(data).sessionId,
        audience.kind === 'workspace' ? audience.workspaceId : null,
      ]),
    );
  }

  /** The `needs-you.*` event types published so far. */
  needsYouTypes(): string[] {
    return this.published
      .map((event) => event.type)
      .filter((type) => type.startsWith('needs-you.'));
  }

  async hear(
    payload: Parameters<typeof AgentHeartbeatFixtures.message>[0],
    workspaceId: string = foundingWorkspaceId,
  ): Promise<void> {
    await this.records.record({
      reporterName: 'seth-laptop',
      benchId: 'studio-mac',
      reportedBy,
      workspaceId,
      hue: 'blue',
      message: AgentHeartbeatFixtures.message(payload),
    });
  }

  async hearSessions(sessionIds: string[]): Promise<void> {
    for (const [index, sessionId] of sessionIds.entries()) {
      await this.hear({ seq: index + 1, sessionId });
    }
  }

  /** Hears the fixtures' session in the founding workspace and a session `there` in `workspaceId`. */
  async hearInTwoWorkspaces(workspaceId: string): Promise<void> {
    await this.hear({ seq: 1 });
    await this.hear({ seq: 2, sessionId: 'there' }, workspaceId);
  }

  async sweepAfter(minutes: number): Promise<number> {
    return this.watchdog.sweep({
      now: new Date(heardAt.getTime() + minutes * 60_000),
    });
  }

  /** When the first session row's liveness last changed. */
  async livenessChangedAt(): Promise<string | undefined> {
    const [state] = await this.records.listUpdatedSince(
      everyFoundingSessionFilter,
    );
    return state?.livenessChangedAt;
  }

  async liveness(): Promise<string[]> {
    const states = await this.records.listUpdatedSince(
      everyFoundingSessionFilter,
    );
    return states.map((state) => state.liveness);
  }
}
