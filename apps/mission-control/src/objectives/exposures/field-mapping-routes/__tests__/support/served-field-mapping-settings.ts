import type { InjectOptions } from 'fastify';

import {
  adaId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import type { FieldMappings } from '#src/objectives/contracts/field-mapping.ts';

export const severity = { id: 'Severity', name: 'Severity' };
export const acmeScope = { connectionId: ownedId, scopeNodeId: 'acme' };
export const priorityField = {
  ...acmeScope,
  setting: 'field',
  kind: 'priority',
};
export const highValue = {
  ...acmeScope,
  setting: 'value',
  fieldId: severity.id,
  rawValue: 'High',
};

/**
 * `/objectives/field-mapping` over Ada’s acme installation, which follows one Project and has
 * seen the value High in a Severity field.
 */
export class ServedFieldMappingSettings {
  private readonly harness = new ObjectivesHarness();

  async seeHigh(): Promise<void> {
    await this.harness.fieldMappings.recordSeen({
      connectionId: ownedId,
      values: [highValue],
    });
  }

  async send(
    options: Pick<InjectOptions, 'method' | 'payload' | 'query'>,
    userId: string | null = adaId,
  ) {
    return (await this.harness.start()).inject({
      ...options,
      url: '/objectives/field-mapping',
      headers: userId === null ? {} : ObjectivesHarness.cookie(userId),
    });
  }

  async firstMapping() {
    const response = await this.send({ method: 'GET' });
    return response.json<FieldMappings>().mappings[0];
  }

  async stop(): Promise<void> {
    await this.harness.stop();
  }
}
