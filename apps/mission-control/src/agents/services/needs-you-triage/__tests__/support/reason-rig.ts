import { inMemoryExecutor } from '#src/platform/__tests__/support/in-memory-executor.ts';
import { everyFoundingSessionFilter } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import {
  WatchdogScenario,
  reportedBy,
} from '#src/agents/__tests__/support/watchdog-scenario.ts';
import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import {
  ReporterOwners,
  reporterOwnerId,
} from '#src/agents/__tests__/support/reporter-owners.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

/** A watchdog scenario with the triage that reads its heartbeats, as a heartbeat route would. */
export class ReasonRig {
  readonly scenario: WatchdogScenario;
  readonly triage: RulesNeedsYouTriage;

  private constructor(props: {
    scenario: WatchdogScenario;
    triage: RulesNeedsYouTriage;
  }) {
    this.scenario = props.scenario;
    this.triage = props.triage;
  }

  async hear(
    payload: NonNullable<Parameters<WatchdogScenario['hear']>[0]>,
  ): Promise<void> {
    await this.scenario.hear(payload);
    const states = await this.scenario.records.listUpdatedSince(
      everyFoundingSessionFilter,
    );
    const state = states.find(
      ({ agentId }) => agentId === (payload.agentId ?? null),
    );
    if (state === undefined) throw new Error('Missing session');
    await this.triage.triage({ state, transaction: inMemoryExecutor });
  }

  /** Triages what the heartbeat moved forward and announces it. */
  async announceHeard(
    payload: NonNullable<Parameters<WatchdogScenario['hear']>[0]>,
  ): Promise<void> {
    await this.scenario.hear(payload);
    const states = await this.scenario.records.listUpdatedSince(
      everyFoundingSessionFilter,
    );
    const state = states.find(
      ({ agentId }) => agentId === (payload.agentId ?? null),
    );
    if (state === undefined) throw new Error('Missing session');
    await this.triage.announce(
      await this.triage.triage({ state, transaction: inMemoryExecutor }),
    );
  }

  /** Hears a question heartbeat, has the owner dismiss its request, and answers the request's id. */
  async hearDismissed(text: string): Promise<string> {
    await this.hear({ seq: 1, status: 'question', question: { text } });
    const [item] = this.scenario.needsYouItems.items;
    await this.scenario.needsYouItems.dismissFor({
      id: item?.id ?? '',
      userIds: [reporterOwnerId],
    });
    return item?.id ?? '';
  }

  reasons(): string[] {
    return [...this.scenario.needsYouItems.resolvedReasons.values()];
  }

  static async open(
    props: { needsYouItems?: InMemoryNeedsYouItems } = {},
  ): Promise<ReasonRig> {
    const owners = await ReporterOwners.of([reportedBy]);
    const scenario = new WatchdogScenario({
      principals: owners,
      ...props,
    });
    return new ReasonRig({
      scenario,
      triage: new RulesNeedsYouTriage({
        repository: scenario.needsYouItems,
        liveEvents: new InProcessLiveEvents(),
        principals: owners,
        questions: scenario.sessionQuestions,
      }),
    });
  }
}
