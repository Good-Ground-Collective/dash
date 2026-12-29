import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { expect, vi } from 'vitest';

import { InMemoryBriefingRepository } from '#src/briefing/__tests__/support/in-memory-briefings.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { SettingsWorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import {
  InMemoryWorkspaceSettingsRepository,
  testBriefingModels,
  testBudgetDefaults,
} from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import type { WorkspaceSettingOverrides } from '#src/workspaces/contracts/workspace-settings.ts';
import { StoredWorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';
import { pricedModels } from '#src/briefing/__tests__/support/workflows/written-briefing.ts';
import { ScriptedWriter } from '#src/briefing/__tests__/support/workflows/scripted-writer.ts';
import { SampleSnapshot } from '#src/briefing/__tests__/support/sample-snapshot.ts';
import type { BriefingSnapshotDigest } from '#src/briefing/contracts/briefing-snapshot.ts';
import type { BriefingOwner } from '#src/briefing/contracts/briefing-owner.ts';
import type { PersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import type { BriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import { DbosBriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  adaId,
  graceId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  InMemoryWorkspaces,
  type MemoryMemberRow,
} from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

export const settle = { timeout: 15_000, interval: 100 };
export const writtenSections = {
  opening: [{ text: 'Work continues on the card. It is close.', href: null }],
  actions: [
    [
      { text: 'Review ', href: null },
      { text: 'the pull request', href: 'https://github.com/acme/web/pull/7' },
      { text: '.', href: null },
    ],
  ],
  closing: [
    {
      text: 'At this rate the card should reach verification by the next update.',
      href: null,
    },
  ],
};

class RecordedSnapshot implements BriefingSnapshot {
  readonly previousBriefingAts: (Date | null)[] = [];
  readonly workspaceIds: string[] = [];

  async of(
    props: BriefingOwner & { previousBriefingAt: Date | null },
  ): Promise<BriefingSnapshotDigest> {
    this.previousBriefingAts.push(props.previousBriefingAt);
    this.workspaceIds.push(props.workspaceId);
    return SampleSnapshot.build();
  }
}

class PeopleAt implements PersonTimeZoneReader {
  zones: Record<string, string> = {};

  async people() {
    return Object.entries(this.zones).map(([userId, timeZone]) => ({
      userId,
      timeZone,
    }));
  }
}

/** The briefing workflows over in-memory storage on a DBOS runtime of its own, with a writer the test scripts. */
export class BriefingWorkflowsFixture {
  readonly briefings = new InMemoryBriefingRepository();
  readonly writer = new ScriptedWriter();
  readonly people = new PeopleAt();
  readonly liveEvents = new InProcessLiveEvents();
  readonly snapshot = new RecordedSnapshot();
  /** Ada and Grace's memberships, both in the founding workspace after `begin`. The older workspace is listed first. */
  readonly members: MemoryMemberRow[] = [];
  readonly workspaces = new InMemoryWorkspaces({
    workspaces: [
      { id: foundingWorkspaceId, name: 'Good Ground Collective' },
      { id: otherWorkspaceId, name: 'Somewhere else' },
    ],
    members: this.members,
  });
  readonly settingsRepository = new InMemoryWorkspaceSettingsRepository({
    ownerTimeZones: {
      [foundingWorkspaceId]: 'America/New_York',
      [otherWorkspaceId]: 'America/New_York',
    },
  });
  /** Every workspace's briefing budget is 1 US dollar until it chooses otherwise. */
  readonly workspaceSettings = new StoredWorkspaceSettings({
    repository: this.settingsRepository,
    budgetDefaults: {
      ...testBudgetDefaults,
      briefingMonthlyBudgetMicroUsd: 1_000_000,
    },
    briefingModels: testBriefingModels,
  });
  readonly workflows = new DbosBriefingWorkflows({
    briefings: this.briefings,
    workspaceSettings: this.workspaceSettings,
    workspaceTimeZones: new SettingsWorkspaceTimeZoneReader({
      settings: this.workspaceSettings,
    }),
    people: this.people,
    snapshot: this.snapshot,
    workspaces: this.workspaces,
    liveEvents: this.liveEvents,
    generation: {
      settings: { models: pricedModels },
      writer: this.writer,
    },
  });
  events: LiveEvent[] = [];
  databaseUrl = '';
  private runtime: DbosWorkflowRuntime | undefined;
  private unsubscribe: (() => void) | undefined;

  async launch(props: { databaseUrl: string; database: string }) {
    const url = new URL(props.databaseUrl);
    const server = new pg.Client({ connectionString: url.toString() });
    await server.connect();
    try {
      await server.query(
        `drop database if exists ${props.database} with (force)`,
      );
    } finally {
      await server.end();
    }
    url.pathname = `/${props.database}`;
    this.databaseUrl = url.toString();
    this.workflows.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await this.workflows.activate();
  }

  begin(): void {
    this.events = [];
    this.unsubscribe = this.liveEvents.subscribe((event) =>
      this.events.push(event),
    );
    this.people.zones = {};
    this.members.length = 0;
    this.join(adaId);
    this.join(graceId);
    this.snapshot.previousBriefingAts.length = 0;
    this.snapshot.workspaceIds.length = 0;
    this.briefings.briefings.length = 0;
    this.settingsRepository.clear();
  }

  /** Has the workspace override these settings, and take the default for the rest. */
  async choose(
    workspaceId: string,
    overrides: Partial<WorkspaceSettingOverrides>,
  ): Promise<void> {
    await this.workspaceSettings.put({
      workspaceId,
      overrides: {
        briefingMonthlyBudgetMicroUsd: null,
        summaryMonthlyBudgetMicroUsd: null,
        mentionMonthlyBudgetMicroUsd: null,
        reviewPickMonthlyBudgetMicroUsd: null,
        briefingModel: null,
        briefingHours: null,
        timeZone: null,
        ...overrides,
      },
    });
  }

  join(userId: string, workspaceId: string = foundingWorkspaceId): void {
    this.members.push({
      workspaceId,
      userId,
      role: 'member',
      lastUsedAt: null,
      createdAt: new Date(),
    });
  }

  end(): void {
    this.unsubscribe?.();
    this.writer.reset();
  }

  async stop(): Promise<void> {
    this.writer.release();
    await this.runtime?.shutdown();
  }

  /** Who each event published so far is addressed to. */
  audiences() {
    return this.events.map(({ audience }) => audience);
  }

  eventTypes(): string[] {
    return this.events.map(({ type }) => type);
  }

  async started() {
    return DBOS.listWorkflows({ workflowName: 'briefingGenerate' });
  }

  /** Holds the writer so one run is in progress, then queues a run for another person behind it. Returns both run ids. */
  async queueBehindHeldRun(): Promise<string[]> {
    this.writer.held = true;
    const running = await this.workflows.regenerate({
      userId: adaId,
      workspaceId: foundingWorkspaceId,
      trigger: 'manual',
    });
    await vi.waitFor(() => {
      expect(this.writer.calls).toBe(1);
    }, settle);
    const queued = await this.workflows.regenerate({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      trigger: 'manual',
    });
    return [running.runId, queued.runId];
  }

  async statusesOf(runIds: string[]) {
    return Promise.all(
      runIds.map(
        async (runId) => (await DBOS.getWorkflowStatus(runId))?.status,
      ),
    );
  }

  /**
   * An instance with no writer that stands in for the process restarting without
   * `OPENAI_API_KEY`. DBOS fixes its registry at launch, so it inherits the registrations this
   * fixture's launched instance made rather than registering its own.
   */
  registeredWithoutWriter(): DbosBriefingWorkflows {
    return Object.create(this.workflows, { generation: { value: null } });
  }

  /**
   * Releases the held run and lets every run still queued be dequeued while the launched
   * instance has no writer, as in a process restarted without `OPENAI_API_KEY`. The writer
   * comes back once nothing is unfinished.
   */
  async releaseHeldRunWithoutWriter(): Promise<void> {
    const configured = Object.getOwnPropertyDescriptor(
      this.workflows,
      'generation',
    );
    Object.defineProperty(this.workflows, 'generation', { value: null });
    try {
      this.writer.release();
      await this.untilSettled();
    } finally {
      if (configured !== undefined) {
        Object.defineProperty(this.workflows, 'generation', configured);
      }
    }
  }

  async untilSettled(): Promise<void> {
    await vi.waitFor(async () => {
      expect(await this.unfinished()).toHaveLength(0);
    }, settle);
  }

  async unfinished() {
    return DBOS.listWorkflows({
      workflowName: 'briefingGenerate',
      status: ['ENQUEUED', 'PENDING'],
    });
  }

  /** Workflows that were never registered, to show what they refuse. */
  static unregistered(props: { configured: boolean }): DbosBriefingWorkflows {
    const writer = new ScriptedWriter();
    return new DbosBriefingWorkflows({
      briefings: new InMemoryBriefingRepository(),
      workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
      workspaceTimeZones: new FixedWorkspaceTimeZones({}),
      people: new PeopleAt(),
      snapshot: new RecordedSnapshot(),
      workspaces: new InMemoryWorkspaces(),
      liveEvents: new InProcessLiveEvents(),
      generation: props.configured
        ? { settings: { models: pricedModels }, writer }
        : null,
    });
  }

  /** The zone in which the clock reads `hour` right now. */
  static zoneWhereItIsNow(hour: number): string {
    const offset = ((hour - new Date().getUTCHours() + 36) % 24) - 12;
    if (offset === 0) return 'Etc/GMT';
    return offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
  }
}
