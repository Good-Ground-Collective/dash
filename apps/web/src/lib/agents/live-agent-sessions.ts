import { createSubscriber } from 'svelte/reactivity';
import { z } from 'zod';
import type {
  AgentSession,
  AgentSessionState,
  AgentSessionUsageTotals,
} from '#lib/agents/agent-session-contracts.ts';
import { AgentSessionLiveEvents } from '#lib/agents/agent-session-live-events.ts';
import { AgentSessions } from '#lib/agents/agent-sessions.ts';
import type { AgentSessionReads } from '#lib/agents/http-agent-sessions.ts';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';

const maxResyncAttempts = 3;

export const liveAgentSessionsPropsSchema = z.object({
  initial: z
    .custom<readonly AgentSession[]>((value) => Array.isArray(value))
    .describe('The sessions the page was rendered with.'),
  loaded: z
    .boolean()
    .describe('False when the page could not read the sessions.'),
  stream: z.custom<LiveEventStream>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
  reads: z.custom<AgentSessionReads>(
    (value) => value instanceof Object && 'list' in value,
  ),
});

export type LiveAgentSessionsProps = z.input<
  typeof liveAgentSessionsPropsSchema
>;

/** The sessions agents reported lately, as the Agents page shows them. Read `sessions` and `loaded` inside a reactive scope. */
export interface AgentSessionFeed {
  readonly sessions: AgentSessions;
  /** False until the sessions have been read once, so a failed first read shows as a notice rather than as an empty page. */
  readonly loaded: boolean;
  /** Follows Mission Control's live events until the returned function is called. */
  start(): () => void;
}

/** Keeps the sessions current from `agent.session.updated` and `agent.session.usage.updated`, and reads them again whenever the connection opens so rows missed in between don't leave it stale. */
export class LiveAgentSessions implements AgentSessionFeed {
  private readonly stream: LiveEventStream;
  private readonly reads: AgentSessionReads;
  private readonly changed = new Set<() => void>();
  private readonly track = createSubscriber((update) => {
    this.changed.add(update);
    return () => {
      this.changed.delete(update);
    };
  });
  private held: AgentSessions;
  private read: boolean;
  private readonly collectors = new Set<AgentSessionState[]>();
  private readonly usageCollectors = new Set<AgentSessionUsageTotals[]>();
  private latestResync = 0;
  private adoptedResync = 0;
  private changes = 0;
  private changesAtLastReset = 0;

  constructor(props: LiveAgentSessionsProps) {
    const valid = liveAgentSessionsPropsSchema.parse(props);
    this.stream = valid.stream;
    this.reads = valid.reads;
    this.held = AgentSessions.of(valid.initial);
    this.read = valid.loaded;
  }

  get sessions(): AgentSessions {
    this.track();
    return this.held;
  }

  get loaded(): boolean {
    this.track();
    return this.read;
  }

  /** How many live events are held for reads still in flight; zero whenever no read is. */
  get retainedEvents(): number {
    let total = 0;
    for (const collector of this.collectors) total += collector.length;
    return total;
  }

  /** Adopts what the page was reloaded with. A reload that only reported a failed read leaves the sessions alone. When live events or a resync have moved the sessions since the last reset, the reloaded snapshot may be older than them, so the sessions are read again instead of being replaced. */
  reset(props: { sessions: readonly AgentSession[]; loaded: boolean }): void {
    if (!props.loaded) return;
    if (this.changes !== this.changesAtLastReset) {
      void this.resync();
      return;
    }
    this.held = AgentSessions.of(props.sessions);
    this.read = true;
    this.notify();
  }

  start(): () => void {
    const endUpdates = this.stream.subscribe({
      definition: AgentSessionLiveEvents.UPDATED,
      onEvent: (state) => {
        for (const collector of this.collectors) collector.push(state);
        this.held = this.held.applyUpdate(state);
        this.changes += 1;
        this.notify();
      },
      onOpen: () => void this.resync(),
    });
    const endUsage = this.stream.subscribe({
      definition: AgentSessionLiveEvents.USAGE_UPDATED,
      onEvent: (totals) => {
        for (const collector of this.usageCollectors) collector.push(totals);
        this.held = this.held.applyUsage(totals);
        this.changes += 1;
        this.notify();
      },
    });
    return () => {
      endUpdates();
      endUsage();
    };
  }

  private notify(): void {
    for (const update of this.changed) update();
  }

  /** An event that lands while the read is in flight makes the read stale, so it goes again. When every read is interrupted, the last snapshot is adopted with the events that landed during it replayed on top. A read that fails leaves the sessions as they are. A read is dropped only once a newer resync has been adopted, so it can't replace fresher sessions. */
  private async resync(): Promise<void> {
    this.latestResync += 1;
    const generation = this.latestResync;
    const arrived: AgentSessionState[] = [];
    const arrivedUsage: AgentSessionUsageTotals[] = [];
    this.collectors.add(arrived);
    this.usageCollectors.add(arrivedUsage);
    try {
      for (let attempt = 0; attempt < maxResyncAttempts; attempt += 1) {
        arrived.length = 0;
        arrivedUsage.length = 0;
        const sessions = await this.reads.list();
        const interrupted = arrived.length > 0;
        if (generation < this.adoptedResync) return;
        if (interrupted && attempt < maxResyncAttempts - 1) continue;

        const replayed = arrived.reduce(
          (held, state) => held.applyUpdate(state),
          AgentSessions.of(sessions),
        );
        this.held = arrivedUsage.reduce(
          (held, totals) => held.applyUsage(totals),
          replayed,
        );
        this.adoptedResync = generation;
        this.read = true;
        this.changes += 1;
        this.notify();
        return;
      }
    } catch {
      return;
    } finally {
      this.collectors.delete(arrived);
      this.usageCollectors.delete(arrivedUsage);
    }
  }
}
