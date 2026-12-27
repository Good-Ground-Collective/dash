import { describe, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  adaId,
  fixedNow,
  graceId,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { FieldMappingNotFoundError } from '#src/objectives/errors.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import { StoredFieldMappingSettings } from '#src/objectives/services/field-mapping-settings/field-mapping-settings.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const target = {
  connectionId: ownedId,
  scopeNodeId: 'acme',
  setting: 'field',
  kind: 'priority',
} as const;

const highValue = {
  connectionId: ownedId,
  scopeNodeId: 'acme',
  setting: 'value',
  fieldId: 'Severity',
  rawValue: 'High',
} as const;

const ada = { userId: adaId, workspaceId: foundingWorkspaceId };

const synced = {
  type: 'objectives.synced',
  audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
  data: { connectionId: ownedId },
};

/** The settings over a new harness, with every event they publish. */
class SettingsUnderTest {
  readonly events: LiveEvent[] = [];
  readonly settings: StoredFieldMappingSettings;
  private readonly harness = new ObjectivesHarness();

  constructor() {
    this.harness.liveEvents.subscribe((event) => this.events.push(event));
    this.settings = new StoredFieldMappingSettings({
      fieldMappings: this.harness.fieldMappings,
      announcer: new LiveFieldMappingChangeAnnouncer({
        liveEvents: this.harness.liveEvents,
      }),
    });
  }

  /** A read meets the value High in acme’s Severity field. */
  async seeHigh(): Promise<void> {
    await this.harness.fieldMappings.recordSeen({
      connectionId: ownedId,
      values: [highValue],
    });
  }

  /** Ada’s Jira site at acme.atlassian.net, with a stored ticket from its NBND space. */
  async followJiraSpace(props: { workspaceId?: string } = {}): Promise<void> {
    const { records, fieldMappings } = this.harness;
    records.add(
      ObjectivesFixtures.target({
        connectionId: personalId,
        provider: 'jira',
        ...props,
      }),
    );
    fieldMappings.sites.set(personalId, 'acme.atlassian.net');
    await records.replace({
      connectionId: personalId,
      records: {
        ...InMemoryObjectiveRecords.empty(),
        tickets: [
          {
            nodeId: 'NBND-1',
            epicNodeId: 'NBND-2',
            position: 0,
            title: 'Ship the invoice page',
            url: 'https://acme.atlassian.net/browse/NBND-1',
            state: 'open',
            statusName: 'To Do',
            stage: 'todo',
            priority: null,
            lastActivityAt: fixedNow.toISOString(),
            assignees: [],
            dueDate: null,
            priorityRaw: null,
            priorityFieldId: null,
            scopeKey: null,
            statusLabels: null,
            projectStatus: null,
            statusCategory: null,
          },
        ],
      },
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }
}

describe('StoredFieldMappingSettings', () => {
  it('publishes objectives.synced after a field choice, a value’s P and a reset', async () => {
    const under = new SettingsUnderTest();
    const { settings, events } = under;
    await under.seeHigh();

    await settings.change({
      ...target,
      ...ada,
      field: { id: 'Severity', name: 'Severity' },
    });
    expect(events).toEqual([synced]);

    await settings.change({ ...highValue, ...ada, priority: 'P2' });
    expect(events).toEqual([synced, synced]);

    await settings.reset({ ...target, ...ada });
    expect(events).toEqual([synced, synced, synced]);
  });

  it('takes a change to a scope spelled in another case', async () => {
    const under = new SettingsUnderTest();
    const { settings } = under;
    const shouted = { ...ada, scopeNodeId: 'ACME' };
    await under.seeHigh();

    await settings.change({
      ...target,
      ...shouted,
      field: { id: 'Severity', name: 'Severity' },
    });
    const { mappings } = await settings.change({
      ...highValue,
      ...shouted,
      priority: 'P3',
    });

    expect(mappings).toMatchObject([
      {
        scopeNodeId: 'acme',
        priorityField: { id: 'Severity' },
        values: [{ rawValue: 'High', overridePriority: 'P3' }],
      },
    ]);
  });

  it('titles a Jira space by its site address', async () => {
    const under = new SettingsUnderTest();
    await under.followJiraSpace();

    const { mappings } = await under.settings.list({ ...ada });

    expect(mappings).toContainEqual(
      expect.objectContaining({
        connectionId: personalId,
        scopeNodeId: 'NBND',
        title: 'acme.atlassian.net',
      }),
    );
  });

  it('refuses another person’s scope and tells nobody', async () => {
    const { settings, events } = new SettingsUnderTest();

    const refused = settings.reset({ ...target, ...ada, userId: graceId });

    await expect(refused).rejects.toBeInstanceOf(FieldMappingNotFoundError);
    expect(events).toEqual([]);
  });
});

describe('StoredFieldMappingSettings announcements', () => {
  it('announces a change to the workspace of the connection', async () => {
    const under = new SettingsUnderTest();
    await under.followJiraSpace({ workspaceId: otherWorkspaceId });

    await under.settings.change({
      ...target,
      ...ada,
      workspaceId: otherWorkspaceId,
      connectionId: personalId,
      scopeNodeId: 'NBND',
      field: { id: 'Severity', name: 'Severity' },
    });

    expect(under.events).toMatchObject([
      { audience: { kind: 'workspace', workspaceId: otherWorkspaceId } },
    ]);
  });

  it('refuses a change to a connection of a workspace the person isn’t acting in', async () => {
    const under = new SettingsUnderTest();
    await under.followJiraSpace({ workspaceId: otherWorkspaceId });

    const refused = under.settings.change({
      ...target,
      ...ada,
      connectionId: personalId,
      scopeNodeId: 'NBND',
      field: { id: 'Severity', name: 'Severity' },
    });

    await expect(refused).rejects.toBeInstanceOf(FieldMappingNotFoundError);
    expect(under.events).toEqual([]);
    expect(await under.settings.list(ada)).not.toMatchObject({
      mappings: [{ connectionId: personalId }],
    });
  });
});
