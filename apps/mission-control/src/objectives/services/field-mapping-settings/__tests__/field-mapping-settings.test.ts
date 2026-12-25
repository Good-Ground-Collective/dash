import { describe, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  adaId,
  graceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { FieldMappingNotFoundError } from '#src/objectives/errors.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import { StoredFieldMappingSettings } from '#src/objectives/services/field-mapping-settings/field-mapping-settings.ts';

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

const synced = {
  type: 'objectives.synced',
  audience: { kind: 'workspace' },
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
}

describe('StoredFieldMappingSettings', () => {
  it('publishes objectives.synced after a field choice, a value’s P and a reset', async () => {
    const under = new SettingsUnderTest();
    const { settings, events } = under;
    await under.seeHigh();

    await settings.change({
      ...target,
      userId: adaId,
      field: { id: 'Severity', name: 'Severity' },
    });
    expect(events).toEqual([synced]);

    await settings.change({ ...highValue, userId: adaId, priority: 'P2' });
    expect(events).toEqual([synced, synced]);

    await settings.reset({ ...target, userId: adaId });
    expect(events).toEqual([synced, synced, synced]);
  });

  it('takes a change to a scope spelled in another case', async () => {
    const under = new SettingsUnderTest();
    const { settings } = under;
    const shouted = { userId: adaId, scopeNodeId: 'ACME' };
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

  it('refuses another person’s scope and tells nobody', async () => {
    const { settings, events } = new SettingsUnderTest();

    const refused = settings.reset({ ...target, userId: graceId });

    await expect(refused).rejects.toBeInstanceOf(FieldMappingNotFoundError);
    expect(events).toEqual([]);
  });
});
